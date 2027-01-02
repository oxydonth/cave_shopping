// privacy: sample-data
import { describe, expect, it } from 'vitest';
import { rng } from '../domain/random.ts';
import { LACTOSE_GROUPS, MILK_ANSWERS } from '../domain/milk.ts';
import type { Avoid, Id, Ingredient, Person, StockItem, WeekPlan } from '../domain/types.ts';
import { eatOut } from './eatOut.ts';
import { fitFor, notFor, recipeLabels } from './fit.ts';
import { isKnown, unknownDishes } from './fixed.ts';
import { itemsForBatch, mealKey, mealNutrition } from './nutrition.ts';
import { potRecipe } from './pot.ts';
import { createPortioner } from './portions.ts';
import { allocate, stockAfterCooking } from './stock.ts';
import { asOrdinary, deriveSwaps, PRINT_VERSION, swapsFor, swapsPrint } from './swaps.ts';
import { FOODS, batch, day, dish, food, meal, person, recipeMap, stockItem, week } from './test/mini.ts';
import { weekInput } from './test/inputs.ts';
import { openKitchen } from './week/kitchen.ts';
import { createJudge, repairWeek } from './week/repair.ts';
import { withTastes } from './week/tastes.ts';
import { validateWeek } from './validate.ts';

const lactose = (group?: Ingredient['lactose']): Partial<Ingredient> => ({
  labels: ['lactose'],
  ...(group && { lactose: group }),
});
const versionOf = (id: Id, more: Partial<Ingredient> = {}): Ingredient => ({
  ...FOODS.get(id)!,
  id: `${id}-lactose-free`,
  versionOf: id,
  lactose: 'free',
  ...more,
});
const extra: Ingredient[] = [
  versionOf('milk'),
  // Other values, to see which of the two was counted.
  versionOf('yoghurt', { per100g: { ...FOODS.get('yoghurt')!.per100g, kcal: 70 } }),
  food('butter', 'dairy', [740, 1, 82], [30, 20], [250], lactose('butter')),
  food('parmesan', 'dairy', [390, 33, 29], [30, 20], [200], lactose('ripened')),
  food('feta', 'dairy', [260, 17, 21], [30, 5], [200], lactose()),
];
const butterFree: Ingredient = {
  ...extra[2]!,
  id: 'butter-lactose-free',
  versionOf: 'butter',
  lactose: 'free',
};
const foods: ReadonlyMap<Id, Ingredient> = new Map([
  ...FOODS,
  ...[...extra, butterFree].map((one): [Id, Ingredient] => [one.id, one]),
]);

const stew = dish(
  'stew',
  ['dinner', 'lunch'],
  [
    ['rice', 200],
    ['mince', 200],
    ['yoghurt', 200],
  ],
  { leftovers: { days: 3, freezable: true } },
);
const topped = dish(
  'topped',
  ['dinner'],
  [
    ['rice', 300],
    ['mince', 200],
    ['yoghurt', 60, 'p'],
  ],
);
const buttered = dish(
  'buttered',
  ['dinner'],
  [
    ['rice', 300],
    ['butter', 20],
  ],
);
const cheesy = dish(
  'cheesy',
  ['dinner'],
  [
    ['rice', 300],
    ['parmesan', 30],
  ],
);
const salad = dish(
  'salad',
  ['dinner'],
  [
    ['rice', 300],
    ['feta', 100],
  ],
);
const recipes = recipeMap(stew, topped, buttered, cheesy, salad);

const careful = (more: Partial<Person> = {}) => person('a', { lactoseFree: { fine: [] }, ...more });
const other = person('b');
const YOGHURT = { yoghurt: 'yoghurt-lactose-free' };
const avoids = (id: Id): Person['avoids'] => [{ what: { ingredientId: id }, when: 'always' }];

describe('swapsFor', () => {
  it('gives one product to the whole pot as soon as one eater needs it', () => {
    expect(swapsFor(stew, [careful(), other], foods)).toEqual(YOGHURT);
    expect(swapsFor(stew, [other], foods)).toEqual({});
    expect(swapsFor(stew, [], foods)).toEqual({});
  });
  it('asks the person about food with little lactose', () => {
    const butter = { butter: 'butter-lactose-free' };
    expect(swapsFor(buttered, [careful()], foods)).toEqual(butter);
    expect(swapsFor(buttered, [careful({ lactoseFree: { fine: ['butter'] } })], foods)).toEqual({});
    expect(swapsFor(cheesy, [careful()], foods)).toEqual({});
  });
  it('keeps what a person chose, and works versions out again', () => {
    const chosen = { mince: 'ham', onion: 'carrot' };
    expect(swapsFor(stew, [other], foods, chosen)).toEqual({ mince: 'ham' });
    expect(swapsFor(stew, [careful()], foods, chosen)).toEqual({ mince: 'ham', ...YOGHURT });
    expect(swapsFor(stew, [other], foods, { mince: 'ham', ...YOGHURT })).toEqual({ mince: 'ham' });
    // Milk was chosen in place of yoghurt.
    const milk = { yoghurt: 'milk-lactose-free' };
    expect(swapsFor(stew, [other], foods, milk)).toEqual({ yoghurt: 'milk' });
    expect(swapsFor(stew, [careful()], foods, { yoghurt: 'milk' })).toEqual(milk);
  });
  it('leaves food alone that this phone does not know', () => {
    expect(swapsFor(stew, [careful()], foods, { mince: 'from-tomorrow' })).toEqual({
      mince: 'from-tomorrow',
      ...YOGHURT,
    });
  });
  it('buys nothing extra for somebody who leaves it off the plate anyway', () => {
    expect(swapsFor(topped, [careful()], foods)).toEqual(YOGHURT);
    expect(swapsFor(topped, [careful({ avoids: avoids('yoghurt') })], foods)).toEqual({});
  });
  it('takes the built-in version before any other', () => {
    const own = { ...foods.get('yoghurt-lactose-free')!, id: 'a-own' };
    expect(swapsFor(stew, [careful()], new Map([['a-own', own], ...foods]))).toEqual(YOGHURT);
    const retired = { ...foods.get('yoghurt-lactose-free')!, retired: true as const };
    const list = new Map([...foods, ['yoghurt-lactose-free', retired], ['a-own', own]] as const);
    expect(swapsFor(stew, [careful()], list)).toEqual({ yoghurt: 'a-own' });
  });
});

describe('a food of which the ordinary one was bought', () => {
  const named = dish(
    'named',
    ['dinner'],
    [
      ['rice', 300],
      ['yoghurt-lactose-free', 100],
    ],
  );

  it('gets no version, whoever eats, also where the dish names the version', () => {
    expect(swapsFor(stew, [careful()], foods, {}, ['yoghurt'])).toEqual({});
    expect(swapsFor(stew, [careful()], foods, YOGHURT, ['yoghurt'])).toEqual({});
    expect(swapsFor(named, [careful()], foods, {}, ['yoghurt'])).toEqual({
      'yoghurt-lactose-free': 'yoghurt',
    });
    // A food chosen in its place stays chosen, as the ordinary one.
    const milk = { yoghurt: 'milk-lactose-free' };
    expect(swapsFor(stew, [careful()], foods, milk, ['milk'])).toEqual({ yoghurt: 'milk' });
    // Bought of another food says nothing about this one.
    expect(swapsFor(stew, [careful()], foods, {}, ['milk'])).toEqual(YOGHURT);
  });

  it('is taken out of a pot without anything else changing', () => {
    const swaps = { mince: 'ham', ...YOGHURT };
    expect(asOrdinary(stew, swaps, ['yoghurt'], foods)).toEqual({ mince: 'ham' });
    expect(asOrdinary(stew, swaps, ['milk'], foods)).toEqual(swaps);
    expect(asOrdinary(stew, { yoghurt: 'milk-lactose-free' }, ['milk'], foods)).toEqual({ yoghurt: 'milk' });
    expect(asOrdinary(named, {}, ['yoghurt'], foods)).toEqual({ 'yoghurt-lactose-free': 'yoghurt' });
    // No version is ever put in: a pot that holds none stays as it is.
    expect(asOrdinary(stew, {}, ['yoghurt'], foods)).toEqual({});
  });

  it('gives the pot another fingerprint, and without one the fingerprint is as before', () => {
    const eaters = [careful()];
    expect(swapsPrint('stew', eaters, [])).toBe(swapsPrint('stew', eaters));
    expect(swapsPrint('stew', eaters, ['yoghurt'])).not.toBe(swapsPrint('stew', eaters));
    expect(swapsPrint('stew', eaters, ['milk', 'yoghurt'])).toBe(
      swapsPrint('stew', eaters, ['yoghurt', 'milk']),
    );
  });
});

describe('fitFor with lactose-free food', () => {
  const fit = (recipe: typeof stew, who: Person) => fitFor(recipe, who, foods);
  it('lets a dish fit if there is a version, and names what to check', () => {
    expect(fit(stew, careful())).toEqual({ fits: true, without: [], because: [] });
    expect(fit(cheesy, careful())).toEqual({
      fits: true,
      without: [],
      because: [],
      checkPack: ['parmesan'],
    });
    expect(fit(cheesy, careful({ lactoseFree: { fine: ['ripened'] } })).checkPack).toBeUndefined();
  });
  it('refuses full lactose without a version, and leaves it off the plate', () => {
    expect(fit(salad, careful())).toEqual({
      fits: false,
      without: [],
      because: [{ ingredientId: 'feta' }],
    });
    const garnished = dish(
      'garnished',
      ['dinner'],
      [
        ['rice', 300],
        ['feta', 30, 'p'],
      ],
    );
    expect(fit(garnished, careful())).toMatchObject({ fits: true, without: ['feta'] });
  });
  it('never brings an avoided food back as its version', () => {
    const who = careful({ avoids: avoids('yoghurt') });
    expect(fitFor(stew, who, foods, YOGHURT)).toEqual({
      fits: false,
      without: [],
      because: [{ ingredientId: 'yoghurt-lactose-free' }],
    });
    // Named as in the recipe, as `Meal.without` wants it.
    expect(fitFor(topped, who, foods, YOGHURT)).toMatchObject({ fits: true, without: ['yoghurt'] });
  });
  it('reads the labels of what is in the pot', () => {
    expect(recipeLabels(stew, foods)).toEqual(['meat', 'lactose']);
    expect(recipeLabels(stew, foods, { mince: 'ham' })).toContain('pork');
    const noPork = person('a', { excludedLabels: ['pork'] });
    expect(fitFor(stew, noPork, foods, { mince: 'ham' }).because).toEqual([{ label: 'pork' }]);
  });
});

describe('notFor', () => {
  it('names the food really in the pot', () => {
    expect(notFor(stew, undefined, careful(), foods)).toEqual(['yoghurt']);
    expect(notFor(stew, YOGHURT, careful(), foods)).toEqual([]);
    expect(notFor(stew, undefined, other, foods)).toEqual([]);
    expect(notFor(buttered, undefined, careful(), foods)).toEqual(['butter']);
    expect(notFor(cheesy, undefined, careful(), foods)).toEqual([]);
    expect(notFor(salad, undefined, careful(), foods)).toEqual(['feta']);
    const noPork = person('a', { excludedLabels: ['pork'], avoids: avoids('rice') });
    expect(notFor(stew, { mince: 'ham' }, noPork, foods)).toEqual(['rice', 'ham']);
  });
});

describe('a pot with swaps', () => {
  const plan = week(
    [batch('one', 'topped', 1, 0, { swaps: YOGHURT }), batch('two', 'topped', 1, 1)],
    [
      meal('a', 0, 'dinner', 'one', 0.5),
      meal('b', 0, 'dinner', 'one', 0.5, ['yoghurt']),
      meal('b', 1, 'dinner', 'two', 1),
    ],
  );
  it('is the recipe itself if nothing changes', () => {
    expect(potRecipe(stew, {})).toBe(stew);
    expect(potRecipe(stew, { onion: 'carrot', rice: 'rice' })).toBe(stew);
    expect(potRecipe(stew, YOGHURT)).toBe(potRecipe(stew, { ...YOGHURT }));
  });
  it('gives two dishes of one recipe different food', () => {
    const dairy = (id: Id) => itemsForBatch(plan, id, recipes, foods).find((row) => row.plate);
    expect(dairy('one')).toMatchObject({ ingredientId: 'yoghurt-lactose-free', insteadOf: 'yoghurt' });
    expect(dairy('one')!.plate).toHaveLength(1);
    expect(dairy('two')).toMatchObject({ ingredientId: 'yoghurt' });
    expect(dairy('two')).not.toHaveProperty('insteadOf');
    const { needs } = allocate(plan, [], recipes, foods, day(-1), { open: [] });
    const need = (id: Id) => needs.find((one) => one.ingredientId === id)?.grams;
    expect(need('yoghurt-lactose-free')).toBeGreaterThan(0);
    expect(need('yoghurt')).toBeGreaterThan(need('yoghurt-lactose-free')!);
  });
  it('counts what is in it, and `without` by the recipe', () => {
    const kcal = (personId: Id) =>
      mealNutrition(plan, mealKey({ personId, date: day(0), slot: 'dinner' }), recipes, foods, []).kcal;
    expect(kcal('a')).toBeCloseTo((300 * 3.5 + 200 * 2 + 60 * 0.7) / 2);
    expect(kcal('b')).toBeCloseTo((300 * 3.5 + 200 * 2) / 2);
  });
  it('takes that food from the stock', () => {
    const stock = ['yoghurt', 'yoghurt-lactose-free'].map((id) => stockItem(id, id, 500, 10));
    const left = stockAfterCooking(plan, 'one', stock, recipes, foods, day(0), { open: [] });
    const grams = (id: Id) =>
      left.filter((one) => one.ingredientId === id).reduce((n, one) => n + one.grams, 0);
    expect(grams('yoghurt')).toBe(500);
    expect(grams('yoghurt-lactose-free')).toBeLessThan(500);
  });
  it('is portioned by its own values, also right after the same dish without them', () => {
    const pots = week(
      [batch('one', 'stew', 1, 0), batch('two', 'stew', 1, 2, { swaps: { mince: 'fish' } })],
      [meal('b', 0, 'dinner', 'one'), meal('b', 2, 'dinner', 'two')],
    );
    const solve = (of: WeekPlan) => createPortioner([other], recipes, foods).solve(of).plan;
    const scaleIn = (of: WeekPlan, id: Id) => solve(of).batches.find((one) => one.id === id)!.scale;
    const alone = week([pots.batches[1]!], [pots.meals[1]!]);
    expect(scaleIn(pots, 'two')).toBeCloseTo(scaleIn(alone, 'two'), 6);
    expect(Math.abs(scaleIn(pots, 'two') - scaleIn(pots, 'one'))).toBeGreaterThan(0.01);
  });
  it('is unknown if it holds something unknown, and nothing throws', () => {
    const odd = week(
      [batch('one', 'stew', 1, 1, { swaps: { mince: 'from-tomorrow' } })],
      [meal('a', 1, 'dinner', 'one', 1)],
    );
    expect(isKnown({ recipes, ingredients: foods }, odd.batches[0]!)).toBe(false);
    expect(unknownDishes([odd], recipes, foods, day(0))).toHaveLength(1);
    const cooking = allocate(odd, [], recipes, foods, day(1), { open: [], batchId: 'one' });
    expect(cooking.unknown).toHaveLength(1);
    expect(allocate(odd, [], recipes, foods, day(0), { open: [] }).needs).toEqual([]);
    expect(createPortioner([careful()], recipes, foods).solve(odd).plan.batches[0]!.swaps).toEqual({
      mince: 'from-tomorrow',
    });
    const derived = deriveSwaps(odd, [careful()], recipes, foods, day(0)).plan;
    expect(derived.batches[0]!.swaps).toEqual({ mince: 'from-tomorrow', ...YOGHURT });
    const codes = validateWeek(odd, [careful()], recipes, foods, { today: day(0), open: [] }).map(
      (p) => p.code,
    );
    expect(codes).toContain('unknownId');
    expect(codes).not.toContain('lactose');
  });
});

describe('deriveSwaps', () => {
  const people = [careful(), other];
  const plan = week(
    [
      batch('past', 'stew', 2, 0, { cooked: true }),
      batch('today', 'stew', 1, 2),
      batch('later', 'stew', 1, 4),
      batch('hers', 'stew', 1, 5),
    ],
    [
      meal('a', 0, 'dinner', 'past', 0.3),
      meal('b', 0, 'dinner', 'past', 0.3),
      meal('a', 3, 'lunch', 'past', 0.4),
      meal('a', 2, 'dinner', 'today', 1),
      meal('a', 4, 'dinner', 'later', 1),
      meal('b', 5, 'dinner', 'hers', 1),
    ],
  );
  const derive = (of: WeekPlan, who = people) => deriveSwaps(of, who, recipes, foods, day(2));
  const swapsOf = (of: WeekPlan) => Object.fromEntries(of.batches.map((one) => [one.id, one.swaps]));

  it('changes nothing for people without the setting', () => {
    const same = derive(plan, [person('a'), other]);
    expect(same.plan).toBe(plan);
    expect(same.ask).toEqual([]);
  });
  it('set in midweek, changes the pots after today only and asks about the one of today', () => {
    const { plan: next, ask } = derive(plan);
    expect(swapsOf(next)).toEqual({ past: undefined, today: undefined, later: YOGHURT, hers: undefined });
    expect(ask).toEqual([{ batchId: 'today', foods: ['yoghurt'] }]);
    const needs = (of: WeekPlan) =>
      allocate(of, [], recipes, foods, day(2), { open: [] }).needs.map((one) => one.ingredientId);
    expect(needs(plan)).not.toContain('yoghurt-lactose-free');
    expect(needs(next)).toContain('yoghurt-lactose-free');
  });
  it('twice gives the same as once', () => {
    const once = derive(plan);
    const twice = derive(once.plan);
    expect(twice.plan).toBe(once.plan);
    expect(twice.ask).toEqual(once.ask);
  });
  it('goes back when nobody needs it any more, and keeps the chosen meat', () => {
    const chosen = { ...plan, batches: plan.batches.map((one) => ({ ...one, swaps: { mince: 'ham' } })) };
    const there = derive(chosen).plan;
    expect(swapsOf(there)['later']).toEqual({ mince: 'ham', ...YOGHURT });
    expect(swapsOf(derive(there, [person('a'), other]).plan)['later']).toEqual({ mince: 'ham' });
    expect(derive(derive(plan).plan, [person('a'), other]).plan).toEqual(plan);
  });
  it('asks no more once an answer is stored', () => {
    const answered = (more: Partial<WeekPlan['batches'][number]>) => ({
      ...plan,
      batches: plan.batches.map((one) => (one.id === 'today' ? { ...one, ...more } : one)),
    });
    expect(derive(answered({ cooked: true })).ask).toEqual([]);
    expect(derive(answered({ cooked: true, swaps: YOGHURT })).ask).toEqual([]);
    expect(derive(answered({ swaps: YOGHURT })).ask).toEqual([]);
  });
  it('leaves a pot alone that was cooked before its day', () => {
    const early = {
      ...plan,
      batches: plan.batches.map((one) => (one.id === 'later' ? { ...one, cooked: true as const } : one)),
    };
    expect(derive(early).plan).toBe(early);
  });

  const codes = (of: WeekPlan) =>
    validateWeek(of, people, recipes, foods, { today: day(2), from: day(2), open: [] }).filter(
      (problem) => problem.code === 'lactose',
    );
  /** Dinner cooked with ordinary yoghurt, then the setting, then the leftovers. */
  it('the validator names each meal from a pot with ordinary food', () => {
    const { plan: next } = derive(plan);
    expect(codes(next)).toMatchObject([
      { severity: 'warning', personId: 'a', date: day(0), ingredientId: 'yoghurt' },
      { severity: 'error', personId: 'a', date: day(3), slot: 'lunch', batchId: 'past' },
      { severity: 'error', personId: 'a', date: day(2), batchId: 'today' },
    ]);
    const answered = {
      ...next,
      batches: next.batches.map((one) => (one.id === 'hers' ? one : { ...one, swaps: YOGHURT })),
    };
    expect(codes(answered)).toEqual([]);
  });
  it('is content if the food is left off the plate', () => {
    const plate = (without?: Id[]) =>
      week([batch('one', 'topped', 1, 2, { cooked: true })], [meal('a', 2, 'dinner', 'one', 1, without)]);
    const all = (of: WeekPlan) =>
      validateWeek(of, people, recipes, foods, { today: day(2), from: day(2), open: [] })
        .filter((p) => ['lactose', 'avoided', 'needlessWithout'].includes(p.code))
        .map((p) => p.code);
    expect(all(plate())).toEqual(['lactose']);
    expect(all(plate(['yoghurt']))).toEqual([]);
  });
  it('a version that is not at home is missing, whatever ordinary food there is', () => {
    const stock: StockItem[] = [stockItem('y', 'yoghurt', 900, 10)];
    const { needs } = allocate(derive(plan).plan, stock, recipes, foods, day(2), { open: [] });
    expect(needs.map((one) => one.ingredientId)).toContain('yoghurt-lactose-free');
    expect(needs.map((one) => one.ingredientId)).not.toContain('yoghurt');
  });
});

describe('a kept pot with ordinary food', () => {
  const kept = (
    who: Person,
    pot: Partial<WeekPlan['batches'][number]> = { cooked: true },
    recipeId = 'stew',
  ) => {
    const keep = {
      batches: [batch('pot', recipeId, 2, 1, pot)],
      meals: [meal('a', 2, 'dinner', 'pot', 0.5), meal('b', 2, 'dinner', 'pot', 0.5)],
    };
    const input = weekInput(1, [who, other], { recipes, ingredients: foods, today: day(2), keep });
    const { input: next, refused } = withTastes(input);
    const meals = next.keep.meals.map((one) => one.personId);
    return { meals, refused: refused.map((one) => one.personId), pots: next.keep.batches.length };
  };
  const isRefused = { meals: ['b'], refused: ['a'], pots: 1 };
  const stays = { meals: ['a', 'b'], refused: [], pots: 1 };
  it('is given up by who needs other food, also if it holds avoided food too', () => {
    expect(kept(careful())).toEqual(isRefused);
    expect(kept(careful({ avoids: avoids('mince') }))).toEqual(isRefused);
    // Not marked as cooked, but due.
    expect(kept(careful({ avoids: avoids('mince') }), {})).toEqual(isRefused);
    expect(kept(careful({ avoids: avoids('yoghurt') }))).toEqual(isRefused);
    expect(kept(careful(), { cooked: true }, 'salad')).toEqual(isRefused);
  });
  it('stays for avoided food alone, as before', () => {
    expect(kept(person('a', { avoids: avoids('mince') }))).toEqual(stays);
    expect(kept(person('a', { avoids: avoids('yoghurt') }))).toEqual(stays);
    const made = { cooked: true as const, swaps: YOGHURT };
    expect(kept(careful({ avoids: avoids('mince') }), made)).toEqual(stays);
    expect(kept(careful({ avoids: avoids('mince') }), made, 'cheesy')).toEqual(stays);
  });
});

describe('a meal out after the setting', () => {
  it('gives no portion of a pot with ordinary food to somebody who needs other food', () => {
    const plan = week(
      [batch('pot', 'stew', 2, 1, { cooked: true }), batch('next', 'cheesy', 1, 3)],
      [
        meal('a', 2, 'dinner', 'pot', 0.5),
        meal('b', 1, 'dinner', 'pot', 0.5),
        meal('a', 3, 'dinner', 'next', 0.5),
        meal('b', 3, 'dinner', 'next', 0.5),
      ],
    );
    const spare = (who: Person) => {
      const input = weekInput(1, [who, other], { recipes, ingredients: foods, today: day(2) });
      const ctx = { ...input, keep: { batches: [plan.batches[0]!], meals: [] }, bought: false };
      return eatOut(plan, ['a'], day(2), ['dinner'], 'eatenOut', {}, ctx).options.map(({ move }) => move);
    };
    expect(spare(person('a'))).toContain('later');
    expect(spare(careful())).not.toContain('later');
  });
});

describe('the week builder', () => {
  const eaters = [careful(), other];
  const openWith = (ids: Id[]) =>
    openKitchen(
      weekInput(1, eaters, {
        recipes,
        ingredients: foods,
        today: day(0),
        shoppingDay: day(0),
        nextOpenDay: day(2),
        stock: ids.map((id) => stockItem(id, id, 900, 9)),
      }),
    );
  it('looks for the product that the eaters need, not for the ordinary one', () => {
    const ordinary = openWith(['rice', 'mince', 'yoghurt']);
    const named = (dishes: readonly { recipe: { id: Id } }[]) => dishes.map((one) => one.recipe.id);
    expect(named(ordinary.choices('dinner', [0, 1], 0))).toEqual([]);
    expect(named(ordinary.choices('dinner', [1], 0))).toEqual(['stew', 'topped']);
    expect(named(ordinary.fromHome('dinner', [0], 0, [900]))).toEqual([]);
    expect(named(ordinary.fromHome('dinner', [1], 0, [900]))).toEqual(['stew', 'topped']);
    const free = openWith(['rice', 'mince', 'yoghurt-lactose-free']);
    expect(named(free.choices('dinner', [0, 1], 0))).toEqual(['stew', 'topped']);
    expect(named(free.choices('dinner', [1], 0))).toEqual([]);
    expect(named(free.fromHome('dinner', [0], 0, [900]))).toEqual(['stew', 'topped']);
  });
  it('takes no chosen meat over to another dish', () => {
    const slow = { ...stew, id: 'slow', minutes: { active: 10, total: 90 } };
    const plain = dish(
      'plain',
      ['dinner'],
      [
        ['rice', 300],
        ['mince', 200],
      ],
    );
    const list = recipeMap(slow, plain);
    const timeLimits = { 1: 30, 2: 30, 3: 30, 4: 30, 5: 30, 6: 30, 7: 30 };
    const diner = person('b', {
      dailyKcal: 900,
      proteinMinG: 20,
      slotShares: { breakfast: 0, lunch: 0, dinner: 1, snack: 0 },
    });
    const out = [0, 2, 3, 4, 5, 6].map((n) => ({
      personId: 'b',
      date: day(n),
      slot: 'dinner' as const,
      kind: 'skipped' as const,
    }));
    const keep = { batches: [], meals: out };
    const input = weekInput(1, [diner], { recipes: list, ingredients: foods, timeLimits, keep });
    const kitchen = openKitchen(input);
    const draft = week(
      [batch('one', 'slow', 1, 1, { swaps: { mince: 'ham' } })],
      [...out, meal('b', 1, 'dinner', 'one')],
    );
    const { plan } = repairWeek(draft, {
      kitchen,
      judge: createJudge(kitchen, createPortioner([diner], list, foods)),
      keep,
      random: rng(1),
      swaps: 30,
      maxSolves: 40,
    });
    expect(plan.batches[0]!.recipeId).toBe('plain');
    expect(plan.batches[0]!.swaps).toBeUndefined();
  });
});

describe('what the swaps of a pot were worked out from', () => {
  const free = person('a', {
    lactoseFree: { fine: ['hidden', 'butter'] },
    avoids: [
      { what: { family: 'rice' }, when: 'raw' },
      { what: { ingredientId: 'mince' }, when: 'always' },
    ],
  });
  const print = swapsPrint('stew', [free]);

  it('has the documented form, which every version of the app must keep', () => {
    // "1:" and FNV-1a, 64 bit, of the JSON of [dish, answers]: per eater who takes lactose-free
    // the JSON of [fine, avoided], both sorted, each avoided one the JSON of [kind, id, when].
    expect(print).toBe('1:495aacd6ffe3094f');
  });

  it('needs another number in front for a new word of an answer, or a new input', () => {
    // A phone that does not know the new one would work every pot out otherwise, and write over
    // the newer phone's for ever. So: raise PRINT_VERSION first, then change what stands here.
    const answer = { fine: true } satisfies Record<keyof NonNullable<Person['lactoseFree']>, true>;
    const when = { always: true, raw: true, cooked: true } satisfies Record<Avoid['when'], true>;
    const what = { ingredientId: true, family: true } satisfies Record<
      Avoid['what'] extends infer W ? (W extends unknown ? keyof W : never) : never,
      true
    >;
    expect([PRINT_VERSION, MILK_ANSWERS, LACTOSE_GROUPS, ...[answer, when, what].map(Object.keys)]).toEqual([
      '1',
      ['all', 'lactoseFree', 'none'],
      ['butter', 'ripened', 'hidden'],
      ['fine'],
      ['always', 'raw', 'cooked'],
      ['ingredientId', 'family'],
    ]);
  });

  it('is the same in any order, and for whoever changes no swap', () => {
    const turned: Person = {
      ...free,
      id: 'b',
      lactoseFree: { fine: ['butter', 'hidden'] },
      avoids: [...free.avoids].reverse(),
    };
    const takesAll = person('c', { avoids: [{ what: { family: 'yoghurt' }, when: 'always' }] });
    expect(swapsPrint('stew', [turned])).toBe(print);
    expect(swapsPrint('stew', [takesAll, free, turned])).toBe(print);
  });

  it('is another for another dish, answer or avoided food', () => {
    const others = [
      swapsPrint('other', [free]),
      swapsPrint('stew', []),
      swapsPrint('stew', [{ ...free, lactoseFree: { fine: ['butter'] } }]),
      swapsPrint('stew', [{ ...free, avoids: free.avoids.slice(1) }]),
      swapsPrint('stew', [{ ...free, avoids: [{ ...free.avoids[0]!, when: 'always' }, free.avoids[1]!] }]),
      swapsPrint('stew', [free, { ...free, lactoseFree: { fine: [] } }]),
    ];
    expect(new Set([print, ...others]).size).toBe(others.length + 1);
  });
});
