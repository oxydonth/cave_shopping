// privacy: sample-data
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { recipes } from '../data/recipes/index.ts';
import { addDays } from '../domain/dates.ts';
import { rng } from '../domain/random.ts';
import type { Batch, Id, Meal, Person, Problem, Recipe, Slot, WeekInput, WeekPlan } from '../domain/types.ts';
import { MAX_SOLVES, buildWeek, search } from './build.ts';
import { SLOTS } from './limits.ts';
import { dishId, itemsForBatch } from './nutrition.ts';
import { choosePacks, packsTotal, toPacks } from './packs.ts';
import { allocate } from './stock.ts';
import { randomInput } from './test/households.ts';
import { WEEK_START, person, weekInput } from './test/inputs.ts';
import { runs } from './test/random-week.ts';
import { simpleCheck } from './test/simple-check.ts';
import { isSound, validateWeek } from './validate.ts';
import { openKitchen } from './week/kitchen.ts';
import { proveImpossible } from './week/prove.ts';

const real = { recipes, ingredients };
const day = (n: number) => addDays(WEEK_START, n);
const two = (more: Partial<Person> = {}, others: Partial<Person> = {}) => [
  person('person-a', 1750, more),
  person('person-b', 2650, others),
];
const errors = (problems: readonly Problem[]) => problems.filter((problem) => problem.severity === 'error');
const codes = (problems: readonly Problem[]) => [...new Set(problems.map((problem) => problem.code))].sort();
const check = (plan: WeekPlan, input: WeekInput) =>
  validateWeek(plan, input.people, input.recipes, input.ingredients, input);

/** The week, or the reasons in the message. Checked by both checkers. */
function found(input: WeekInput): WeekPlan {
  const result = buildWeek(input);
  if (!('plan' in result)) throw new Error(JSON.stringify([result.impossible, result.problems]));
  const { plan } = result;
  expect(errors(check(plan, input))).toEqual([]);
  if (input.keep.meals.length === 0)
    expect(simpleCheck(plan, input.people, input.recipes, input.ingredients)).toEqual([]);
  return plan;
}
function failed(input: WeekInput) {
  const result = buildWeek(input);
  if ('plan' in result) throw new Error('a week was found');
  expect(result.impossible.length).toBeGreaterThan(0);
  expect(result.problems).toEqual(check(result.closest, input));
  return result;
}
const recipeOf = (plan: WeekPlan, meal: Meal) =>
  recipes.get(plan.batches.find((batch) => batch.id === meal.batchId)!.recipeId)!;
const mealAt = (plan: WeekPlan, personId: Id, n: number, slot: Slot) =>
  plan.meals.find((meal) => meal.personId === personId && meal.date === day(n) && meal.slot === slot)!;
/** Only these dishes, and all others that are not for the slot. */
const only = (slot: Slot, keep: (recipe: Recipe) => boolean) =>
  new Map([...recipes].filter(([, recipe]) => !recipe.slots.includes(slot) || keep(recipe)));

describe('with the real dishes', () => {
  it.each([
    [1200, 1200],
    [1200, 3000],
    [1450, 2150],
    [1750, 2650],
    [3000, 3000],
  ])('finds every week for %d and %d kcal, with and without a freezer', { timeout: 60_000 }, (one, other) => {
    for (let seed = 1; seed <= runs(30); seed++)
      for (const freezerGrams of [0, 1500]) {
        const people = [person('person-a', one), person('person-b', other)];
        const plan = found(weekInput(seed, people, { ...real, freezerGrams }));
        const dinners = plan.meals.filter((meal) => meal.slot === 'dinner').map((meal) => meal.batchId);
        expect(new Set(dinners).size).toBeGreaterThanOrEqual(4);
      }
  });

  it('varies, but not at any price: few foods to buy, few different breakfasts', () => {
    const count = runs(50);
    const sums = { rows: 0, small: 0, dishes: 0, eggs: 0 };
    for (let seed = 1; seed <= count; seed++) {
      const input = weekInput(seed, two(), real);
      const plan = found(input);
      const { needs } = allocate(plan, [], recipes, ingredients, input.today, {
        open: [],
        freezerGrams: 1500,
      });
      sums.rows += toPacks(needs, () => null, { ingredients, shoppingDay: input.shoppingDay }).items.length;
      const small = plan.meals.filter((meal) => meal.slot === 'breakfast' || meal.slot === 'snack');
      sums.small += new Set(small.map((meal) => recipeOf(plan, meal).id)).size;
      sums.dishes += new Set(plan.batches.map((batch) => batch.recipeId)).size;
      sums.eggs += needs.find((need) => need.ingredientId === 'egg')?.grams ?? 0;
    }
    // Before foods and breakfasts were shared: 70 rows, 18.5 breakfasts and snacks.
    expect(sums.rows / count).toBeLessThan(56);
    expect(sums.small / count).toBeLessThan(11);
    expect(sums.small / count).toBeGreaterThan(5);
    expect(sums.dishes / count).toBeGreaterThan(14);
    // Sharing alone led to 50 eggs a week.
    expect(sums.eggs / count).toBeLessThan(2200);
  });

  it('hardly ever opens a further pack for a few grams', () => {
    const count = runs(100);
    let few = 0;
    for (let seed = 1; seed <= count; seed++) {
      const input = weekInput(seed, two(), real);
      const { needs } = allocate(found(input), [], recipes, ingredients, input.today, {
        open: [],
        freezerGrams: 1500,
      });
      for (const { ingredientId, grams, usedGrams = grams } of needs) {
        const { packs, gramsPerPiece = 0 } = ingredients.get(ingredientId)!;
        const chosen = choosePacks(grams, packs);
        const last = Math.min(...chosen.map((pack) => pack.grams));
        const over = grams - packsTotal(chosen) + last;
        // Not the only pack, not a single onion, and not because an open pack goes off.
        if (over < grams - 0.5 && last > gramsPerPiece && grams <= usedGrams + 0.5 && over < 0.1 * last)
          few++;
      }
    }
    // 0.35 a week; 0.85 without fit-packs.ts.
    expect(few / count).toBeLessThan(0.6);
  });

  it('serves nearly every dish in some week, and none in every week', () => {
    const weeks = 100;
    const times = new Map<Id, number>();
    for (let seed = 1; seed <= weeks; seed++) {
      const plan = found(weekInput(seed, two(), real));
      for (const id of new Set(plan.batches.map((batch) => batch.recipeId)))
        times.set(id, (times.get(id) ?? 0) + 1);
    }
    expect(times.size).toBeGreaterThan(0.75 * recipes.size);
    expect(Math.max(...times.values())).toBeLessThan(0.97 * weeks);
    // The pack of saffron weighs less than a gram.
    const hasSaffron = (id: Id) => recipes.get(id)!.items.some((row) => row.ingredientId === 'saffron');
    expect([...times.keys()].some(hasSaffron)).toBe(true);
  });

  it('knows every dish and food of ours as sound', () => {
    expect(
      [...recipes.values()].filter((recipe) => !isSound(recipe, ingredients)).map(({ id }) => id),
    ).toEqual([]);
  });

  it('one person alone, three people, and nobody', () => {
    found(weekInput(1, [person('person-a', 2150)], real));
    found(weekInput(2, [...two(), person('person-c', 1350)], real));
    expect(found(weekInput(3, [], real)).meals).toEqual([]);
  });

  it('gives the same answer twice and leaves its input alone', () => {
    for (let seed = 1; seed <= runs(20); seed++) {
      const input = randomInput(seed, { avoided: 3 });
      const before = structuredClone({ ...input, recipes: null, ingredients: null });
      expect(buildWeek(input)).toEqual(buildWeek(input));
      expect({ ...input, recipes: null, ingredients: null }).toEqual(before);
    }
    const [one, other] = [1, 2].map((seed) => found(weekInput(seed, two(), real)));
    expect(one!.batches.map((batch) => batch.recipeId)).not.toEqual(
      other!.batches.map((batch) => batch.recipeId),
    );
  });

  it('names new batches with ids that no other batch has', () => {
    const input = weekInput(5, two(), real);
    const first = found(input);
    const form = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const ids = first.batches.map((batch) => batch.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(form);
    // Another plan that happens to hold these ids already.
    const older = {
      ...first,
      id: 'older',
      batches: first.batches.map((batch) => ({ ...batch, cooked: true })),
    };
    const second = found({ ...input, open: [older] });
    expect(second.batches.filter((batch) => ids.includes(batch.id))).toEqual([]);
  });

  it('follows ratings and what is at home, but never into an invalid week', { timeout: 60_000 }, () => {
    const liked = 'rindergulasch';
    const times = (more: Partial<WeekInput>) => {
      let count = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const plan = found(weekInput(seed, two(), { ...real, ...more }));
        if (plan.batches.some((batch) => batch.recipeId === liked)) count++;
      }
      return count;
    };
    const plain = times({});
    expect(times({ ratings: { [liked]: 1 } })).toBeGreaterThan(plain);
    expect(times({ ratings: { [liked]: -1 } })).toBeLessThan(plain);
    expect(times({ prefer: { [liked]: 1 } })).toBeGreaterThan(plain);
    expect(times({ recentRecipes: [liked] })).toBeLessThan(plain);
  });

  it('never serves a retired dish, an excluded one, or one with a retired food', () => {
    const plan = found(weekInput(1, two(), real));
    const dinner = recipeOf(plan, mealAt(plan, 'person-a', 0, 'dinner'));
    const without = (more: Partial<WeekInput>) => {
      const used = found(weekInput(1, two(), { ...real, ...more })).batches;
      expect(used.map((batch) => batch.recipeId)).not.toContain(dinner.id);
    };
    without({ recipes: new Map(recipes).set(dinner.id, { ...dinner, retired: true }) });
    const food = dinner.items[0]!.ingredientId;
    without({ ingredients: new Map(ingredients).set(food, { ...ingredients.get(food)!, retired: true }) });
    without({ people: two({ excludedRecipes: [dinner.id] }) });
  });

  it('two versions of an own dish are one dish', () => {
    const original = recipes.get('rindergulasch')!;
    const version = { ...original, id: 'own-goulash', rootId: original.id };
    const all = new Map(recipes).set(version.id, version);
    for (let seed = 1; seed <= 25; seed++) {
      const plan = found(weekInput(seed, two(), { ...real, recipes: all, ratings: { [original.id]: 1 } }));
      const same = plan.batches.filter((batch) => dishId(all.get(batch.recipeId)!) === original.id);
      expect(same.length).toBeLessThanOrEqual(1);
    }
  });
});

describe('a usual breakfast', () => {
  const PORRIDGE = 'haferbrei-apfel-walnuss';
  const BREAD = 'brot-kaese-paprika';
  const usual = (recipeId: Id, servings: number): Partial<Person> => ({
    usual: { breakfast: { recipeId, servings } },
  });

  it('comes every day with the same grams, and nobody else gets the dish', () => {
    for (let seed = 1; seed <= runs(50); seed++) {
      const plan = found(weekInput(seed, two(usual(BREAD, 0.9)), real));
      const grams = new Set<string>();
      for (let n = 0; n < 7; n++) {
        const meal = mealAt(plan, 'person-a', n, 'breakfast');
        const batch = plan.batches.find((one) => one.id === meal.batchId)!;
        expect(batch).toMatchObject({ recipeId: BREAD, cookDate: day(n) });
        grams.add(
          JSON.stringify(itemsForBatch(plan, batch.id, recipes, ingredients).map((item) => item.grams)),
        );
      }
      expect(grams.size).toBe(1);
      const elsewhere = plan.meals.filter(
        (meal) =>
          recipeOf(plan, meal).id === BREAD && (meal.personId !== 'person-a' || meal.slot !== 'breakfast'),
      );
      expect(elsewhere).toEqual([]);
    }
  });
  it('is one batch a day for two people, 0.8 and 1.2 servings', () => {
    const plan = found(weekInput(1, two(usual(PORRIDGE, 0.8), usual(PORRIDGE, 1.2)), real));
    const batches = plan.batches.filter((batch) => batch.recipeId === PORRIDGE);
    expect(batches).toHaveLength(7);
    for (const batch of batches) expect(batch.scale).toBe(1);
    const shares = plan.meals.filter((meal) => meal.slot === 'breakfast').map((meal) => meal.share);
    expect(shares.filter((share) => Math.abs(share! - 0.4) < 1e-9)).toHaveLength(7);
    expect(shares.filter((share) => Math.abs(share! - 0.6) < 1e-9)).toHaveLength(7);
  });
  it('gives way to guests, and to what the person must not eat any more', () => {
    const guests = [{ date: day(2), slot: 'breakfast' as const, batchId: '', servings: 2 }];
    const plan = found(weekInput(2, two(usual(BREAD, 0.9)), { ...real, guests }));
    const [one, other] = ['person-a', 'person-b'].map((id) => mealAt(plan, id, 2, 'breakfast').batchId);
    expect(one).toBe(other);
    expect(plan.guests).toEqual([{ ...guests[0], batchId: one }]);
    const allergic = two({ ...usual(BREAD, 0.9), excludedLabels: ['lactose'] });
    const without = found(weekInput(2, allergic, real));
    expect(without.batches.some((batch) => batch.recipeId === BREAD)).toBe(false);
  });
  it('is not to blame for a day with a skipped meal', () => {
    const meals = (['person-a', 'person-b'] as const).map((personId): Meal => ({
      personId,
      date: day(1),
      slot: 'lunch',
      kind: 'skipped',
    }));
    const plan = found(
      weekInput(3, two({}, usual(PORRIDGE, 1.4)), { ...real, keep: { batches: [], meals } }),
    );
    expect(mealAt(plan, 'person-b', 1, 'breakfast').share).toBe(1);
  });
  it('may take longer than the time allows', () => {
    const slow = { ...recipes.get(BREAD)!, minutes: { active: 20, total: 90 } };
    const input = weekInput(1, two(usual(BREAD, 0.9)), {
      ...real,
      recipes: new Map(recipes).set(BREAD, slow),
      timeLimits: { 1: 30 },
    });
    const tooLong = check(found(input), input).filter((problem) => problem.code === 'overTime');
    expect(tooLong).toMatchObject([{ severity: 'warning', date: day(1), recipeId: BREAD }]);
  });
});

describe('what the household has fixed', () => {
  it('keeps a pinned dinner on its day, whichever it is', { timeout: 60_000 }, () => {
    const dinners = [...recipes.values()].filter((recipe) => recipe.slots.includes('dinner'));
    let hits = 0;
    const count = runs(100);
    for (let seed = 1; seed <= count; seed++) {
      const random = rng(seed);
      const recipe = dinners[Math.floor(random() * dinners.length)]!;
      const n = Math.floor(random() * 7);
      const pinned: Batch = { id: 'pinned', recipeId: recipe.id, scale: 0, cookDate: day(n) };
      const input = weekInput(seed, two(), { ...real, keep: { batches: [pinned], meals: [] } });
      const result = buildWeek(input);
      const plan = 'plan' in result ? result.plan : result.closest;
      if ('plan' in result) hits++;
      for (const id of ['person-a', 'person-b']) expect(mealAt(plan, id, n, 'dinner').batchId).toBe('pinned');
      const kept = plan.batches.find((batch) => batch.id === 'pinned');
      expect(kept).toMatchObject({ cookDate: day(n), recipeId: recipe.id });
    }
    expect(hits / count).toBeGreaterThan(0.85);
  });

  it('keeps cooked food and past meals as they were, and builds the rest', () => {
    for (let seed = 1; seed <= runs(40); seed++) {
      const first = found(weekInput(seed, two(), real));
      const n = 1 + (seed % 5);
      const batches = first.batches
        .filter((batch) => batch.cookDate < day(n))
        .map((batch) => ({ ...batch, cooked: true }));
      const meals = first.meals.filter((meal) => meal.date < day(n));
      const input = weekInput(seed + 1000, two(), {
        ...real,
        id: first.id,
        today: day(n),
        shoppingDay: day(n),
        keep: { batches, meals },
      });
      const result = buildWeek(input);
      const plan = 'plan' in result ? result.plan : result.closest;
      expect(errors(check(plan, input)), `seed ${seed}`).toEqual([]);
      expect(plan.batches.filter((batch) => batch.cookDate < day(n))).toEqual(batches);
      expect(plan.meals.filter((meal) => meal.date < day(n))).toEqual(meals);
    }
  });

  it('starts in the middle of a week: nothing for the days that are over', () => {
    for (let days = 1; days <= 6; days++)
      for (let seed = 1; seed <= runs(15); seed++) {
        const meals = Array.from({ length: days }, (_, n) =>
          ['person-a', 'person-b'].flatMap((personId) =>
            SLOTS.map((slot): Meal => ({ personId, date: day(n), slot, kind: 'skipped' })),
          ),
        ).flat();
        const trip = day(days - (seed % 2));
        const plan = found(
          weekInput(seed, two(), { ...real, shoppingDay: trip, today: trip, keep: { batches: [], meals } }),
        );
        expect(plan.batches.filter((batch) => batch.cookDate < day(days))).toEqual([]);
      }
  });

  it('cooks as many dinners as asked, guests or not', () => {
    for (const cookDays of [3, 4, 5, 7])
      for (let seed = 1; seed <= runs(20); seed++) {
        const guests = [{ date: day(seed % 7), slot: 'dinner' as const, batchId: '', servings: 3 }];
        const plan = found(weekInput(seed, two(), { ...real, cookDays, guests }));
        const dinners = plan.meals.filter((meal) => meal.slot === 'dinner').map((meal) => meal.batchId);
        const days = plan.batches
          .filter((batch) => dinners.includes(batch.id))
          .map((batch) => batch.cookDate);
        expect(new Set(days).size).toBe(cookDays);
        // Guests get a fresh dinner, enough of it.
        const pot = plan.batches.find((batch) => batch.id === plan.guests[0]!.batchId)!;
        expect(pot.cookDate).toBe(guests[0]!.date);
        expect(pot.scale).toBeGreaterThan(1.5);
      }
  });

  it('respects the minutes of every weekday', () => {
    for (let seed = 1; seed <= runs(30); seed++) {
      const timeLimits = { 1: 30, 2: 30, 3: 30, 4: 30, 5: 30 };
      const plan = found(weekInput(seed, two(), { ...real, timeLimits }));
      for (const { cookDate, recipeId } of plan.batches)
        if (cookDate >= day(1) && cookDate <= day(5))
          expect(recipes.get(recipeId)!.minutes.total).toBeLessThanOrEqual(30);
    }
  });
});

describe('when there is no week', () => {
  it('one breakfast that suits: the others stay open, and the search ends', () => {
    const [breakfast] = [...recipes.values()].filter((recipe) => recipe.slots.join() === 'breakfast');
    const input = weekInput(1, two(), {
      ...real,
      recipes: only('breakfast', (recipe) => recipe.id === breakfast!.id),
    });
    expect(search(input).solves).toBeLessThanOrEqual(MAX_SOLVES);
    const { proven, impossible, closest, problems } = failed(input);
    expect(proven).toBe(false);
    expect(impossible).toContainEqual(expect.objectContaining({ code: 'tooFewDishes', slot: 'breakfast' }));
    // Four days each are allowed.
    const open = errors(problems).filter((problem) => problem.code === 'missingMeal');
    expect(open.length).toBeGreaterThanOrEqual(6);
    expect(open.every((problem) => problem.slot === 'breakfast')).toBe(true);
    expect(closest.meals.filter((meal) => meal.slot === 'dinner')).toHaveLength(14);
  });
  it('nothing for a slot: proven, for each day and person', () => {
    const input = weekInput(1, two(), { ...real, recipes: only('breakfast', () => false) });
    const { proven, impossible } = failed(input);
    expect(proven).toBe(true);
    expect(codes(impossible)).toEqual(['noRecipeForSlot']);
    expect(impossible).toHaveLength(14);
  });
  it('no dish at all', () => {
    const { proven, closest } = failed(weekInput(1, two(), { ...real, recipes: new Map() }));
    expect(proven).toBe(true);
    expect(closest.batches).toEqual([]);
  });
  it('every dish too slow: a slow one rather than none', () => {
    const timeLimits = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1 };
    const { proven, impossible, problems } = failed(weekInput(1, two(), { ...real, timeLimits }));
    expect(proven).toBe(true);
    expect(codes(impossible)).toEqual(['noRecipeForSlot']);
    expect(codes(errors(problems))).toEqual(['overTime']);
    expect(errors(problems)[0]).toMatchObject({ limit: 1 });
  });
  it.each([
    ['targetTooHigh', { dailyKcal: 6000, proteinMinG: 0 }],
    ['targetTooLow', { dailyKcal: 200, proteinMinG: 0 }],
    ['proteinTooHigh', { dailyKcal: 1450, proteinMinG: 330 }],
  ])('%s, with the exact limit', (code, more) => {
    const { proven, impossible } = failed(weekInput(1, two(more), real));
    expect(proven).toBe(true);
    expect(codes(impossible)).toContain(code);
    for (const problem of impossible) expect(problem).toMatchObject({ personId: 'person-a' });
    expect(impossible[0]!.limit).toBeGreaterThan(0);
  });
  it.each([[{ people: two({ dailyKcal: NaN }) }], [{ freezerGrams: NaN }], [{ cookDays: NaN }]])(
    'refuses what is no number: %o',
    (more) => {
      const { proven, impossible } = failed(weekInput(1, two(), { ...real, ...more }));
      expect(proven).toBe(true);
      expect(codes(impossible)).toEqual(['badInput']);
    },
  );
  it('a pinned dish that somebody must not eat stays off that plate, or is named', () => {
    const labels: Partial<Person> = { excludedLabels: ['gluten'] };
    const pinned = { id: 'pinned', recipeId: 'nudeln-hacksosse', scale: 0, cookDate: day(2) };
    const keep = { batches: [pinned], meals: [] };
    const plan = found(weekInput(1, two(labels), { ...real, keep }));
    expect(mealAt(plan, 'person-a', 2, 'dinner').batchId).not.toBe('pinned');
    expect(mealAt(plan, 'person-b', 2, 'dinner').batchId).toBe('pinned');
    const { problems } = failed(weekInput(1, two(labels, labels), { ...real, keep }));
    expect(codes(errors(problems))).toContain('excluded');
  });

  it('proves no more than the tolerance of a day allows', () => {
    const proofFor = (dailyKcal: number) =>
      proveImpossible(
        openKitchen(weekInput(1, [person('person-a', dailyKcal, { proteinMinG: 0 })], real)),
      ).filter((problem) => problem.code === 'targetTooLow');
    // What the smallest day brings is just reached by a target that is 3% lower.
    const least = Math.min(...proofFor(200).map((problem) => problem.limit!));
    expect(proofFor((least / 1.03) * 0.999)).toHaveLength(7);
    expect(proofFor((least / 1.03) * 1.001).length).toBeLessThan(7);
  });

  it('a proof is never wrong: no week is ever found where one is given', { timeout: 120_000 }, () => {
    let proofs = 0;
    for (let seed = 1; seed <= runs(60); seed++) {
      const random = rng(seed);
      const input = randomInput(seed, { avoided: Math.floor(random() * 6) });
      for (const one of input.people) {
        one.dailyKcal = Math.round(900 + 3500 * random());
        one.bufferKcal = 0;
        one.proteinMinG = Math.round((one.dailyKcal * (0.08 + 0.18 * random())) / 4);
      }
      const some = new Map([...recipes].filter(() => random() < 0.6));
      const hard = { ...input, recipes: some };
      const proof = proveImpossible(openKitchen(hard));
      if (proof.length > 0) proofs++;
      for (let again = 0; again < 3; again++) {
        const result = buildWeek({ ...hard, seed: seed * 100 + again });
        if ('plan' in result) expect(proof, `seed ${seed}`).toEqual([]);
        else if (result.proven) expect(result.impossible).toEqual(proof);
      }
    }
    expect(proofs).toBeGreaterThan(runs(60) / 10);
  });
});
