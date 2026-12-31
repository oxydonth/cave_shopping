// privacy: sample-data
import { describe, expect, it } from 'vitest';
import { rng } from '../domain/random.ts';
import type { Meal, Person, Problem, Recipe, Slot, WeekPlan } from '../domain/types.ts';
import { batchItems, itemsForBatch, mealKey, mealNutrition } from './nutrition.ts';
import { createPortioner, setPortions } from './portions.ts';
import { FOODS, batch, day, dish, guests, meal, person, recipeMap, week } from './test/mini.ts';
import { poolIngredients, poolRecipes } from './test/pool.ts';
import { randomWeek, runs } from './test/random-week.ts';
import { simpleCheck } from './test/simple-check.ts';
import { SOLVABLE_SEEDS } from './test/solvable-seeds.ts';

const errors = (problems: Problem[]) => problems.filter((problem) => problem.severity === 'error');
const shareOf = (plan: WeekPlan, personId: string, n: number, slot: Slot) =>
  plan.meals.find((one) => mealKey(one) === `${personId}|${day(n)}|${slot}`)!.share!;
const scaleOf = (plan: WeekPlan, id: string) => plan.batches.find((one) => one.id === id)!.scale;
/** Calories of one person on one day. */
const kcalOn = (plan: WeekPlan, personId: string, n: number, recipes: ReadonlyMap<string, Recipe>) =>
  plan.meals
    .filter((one) => one.personId === personId && one.date === day(n))
    .reduce((sum, one) => sum + mealNutrition(plan, mealKey(one), recipes, FOODS, []).kcal, 0);

// Per serving: porridge 370, rice 350, stew 700 (rice 100 g + oil 38.9 g), snack 300.
const porridge = dish('porridge', ['breakfast'], [['oats', 200]]);
const rice = dish('rice-dish', ['lunch'], [['rice', 200]]);
const stew = dish(
  'stew',
  ['lunch', 'dinner'],
  [
    ['rice', 200],
    ['oil', (700 / 900) * 100],
  ],
);
const snack = dish('snack', ['snack'], [['oats', (300 / 370) * 200]]);
const recipes = recipeMap(porridge, rice, stew, snack);

/** One day; the other days stay open and are reported as such. */
const oneDay = (persons: string[], guestServings = 0): WeekPlan =>
  week(
    [
      batch('b', 'porridge', 0, 0),
      batch('l', 'rice-dish', 0, 0),
      batch('d', 'stew', 0, 0),
      batch('s', 'snack', 0, 0),
    ],
    persons.flatMap((id) => [
      meal(id, 0, 'breakfast', 'b'),
      meal(id, 0, 'lunch', 'l'),
      meal(id, 0, 'dinner', 'd'),
      meal(id, 0, 'snack', 's'),
    ]),
    guestServings > 0 ? [guests(0, 'dinner', 'd', guestServings)] : [],
  );
const ofDay = (problems: Problem[]) => errors(problems).filter((problem) => problem.code !== 'missingMeal');

// Wants 555 + 420 + 1050 + 300 kcal: 1.5, 1.2, 1.5 and 1 servings.
const a = (more: Partial<Person> = {}) =>
  person('person-a', {
    dailyKcal: 2325,
    proteinMinG: 0,
    slotShares: { breakfast: 555, lunch: 420, dinner: 1050, snack: 300 },
    ...more,
  });
// Wants 370 + 350 + 700 + 150 kcal: 1, 1, 1 and 0.5 servings.
const b = (more: Partial<Person> = {}) =>
  person('person-b', {
    dailyKcal: 1570,
    proteinMinG: 0,
    slotShares: { breakfast: 370, lunch: 350, dinner: 700, snack: 150 },
    ...more,
  });

describe('portions worked out by hand', () => {
  it('gives everybody the share of their slots', () => {
    const { plan, problems } = setPortions(oneDay(['person-a', 'person-b']), [a(), b()], recipes, FOODS);
    expect(ofDay(problems)).toEqual([]);
    expect(scaleOf(plan, 'b')).toBeCloseTo(1.25, 9);
    expect(shareOf(plan, 'person-a', 0, 'breakfast')).toBeCloseTo(0.6, 9);
    expect(shareOf(plan, 'person-b', 0, 'breakfast')).toBeCloseTo(0.4, 9);
    expect(scaleOf(plan, 'l')).toBeCloseTo(1.1, 9);
    expect(shareOf(plan, 'person-a', 0, 'lunch')).toBeCloseTo(1.2 / 2.2, 9);
    expect(scaleOf(plan, 'd')).toBeCloseTo(1.25, 9);
    expect(scaleOf(plan, 's')).toBeCloseTo(0.75, 9);
    expect(shareOf(plan, 'person-b', 0, 'snack')).toBeCloseTo(1 / 3, 9);
  });

  it('keeps the buffer free', () => {
    const { plan } = setPortions(
      oneDay(['person-a']),
      [a({ dailyKcal: 2425, bufferKcal: 100 })],
      recipes,
      FOODS,
    );
    expect(kcalOn(plan, 'person-a', 0, recipes)).toBeCloseTo(2325, 6);
  });

  it('cooks more for guests and leaves the plates of the others alone', () => {
    const { plan } = setPortions(oneDay(['person-a', 'person-b'], 2), [a(), b()], recipes, FOODS);
    // 1.5 + 1 + 2 servings.
    expect(scaleOf(plan, 'd')).toBeCloseTo(2.25, 9);
    expect(shareOf(plan, 'person-a', 0, 'dinner')).toBeCloseTo(1.5 / 4.5, 9);
    expect(shareOf(plan, 'person-b', 0, 'dinner')).toBeCloseTo(1 / 4.5, 9);
  });

  it('stops at the largest portion and lets the other meals fill the gap', () => {
    // Lunch wants 840 of 2745 kcal, but 1.8 servings of rice are 630. The missing 210 are spread over
    // the others by their shares, 1905 in all: 555, 1050 and 300, each times 2115 / 1905.
    const hungry = a({
      dailyKcal: 2745,
      slotShares: { breakfast: 555, lunch: 840, dinner: 1050, snack: 300 },
    });
    const { plan } = setPortions(oneDay(['person-a']), [hungry], recipes, FOODS);
    expect(scaleOf(plan, 'l') * 2).toBeCloseTo(1.8, 9);
    expect(scaleOf(plan, 'b') * 2 * 370).toBeCloseTo((555 * 2115) / 1905, 6);
    expect(kcalOn(plan, 'person-a', 0, recipes)).toBeCloseTo(2745, 6);
  });

  it('closes the gap when someone goes without an item', () => {
    // 2 servings: rice 700 + yoghurt 300 kcal. A leaves the yoghurt, so a serving is 350 kcal and
    // 525 kcal are 1.5 servings; B's 500 kcal are 1 serving.
    const bowl = dish(
      'bowl',
      ['dinner'],
      [
        ['rice', 200],
        ['yoghurt', 500, 'rp'],
      ],
    );
    const only = (id: string, kcal: number, more: Partial<Person> = {}) =>
      person(id, {
        dailyKcal: kcal,
        proteinMinG: 0,
        slotShares: { breakfast: 0, lunch: 0, dinner: 1, snack: 0 },
        ...more,
      });
    const plan = week(
      [batch('d', 'bowl', 0, 0)],
      [meal('person-a', 0, 'dinner', 'd'), meal('person-b', 0, 'dinner', 'd')],
    );
    const people = [
      only('person-a', 525, { avoids: [{ what: { ingredientId: 'yoghurt' }, when: 'raw' }] }),
      only('person-b', 500),
    ];
    const { plan: solved, problems } = setPortions(plan, people, recipeMap(bowl), FOODS);
    expect(ofDay(problems)).toEqual([]);
    expect(solved.meals[0]!.without).toEqual(['yoghurt']);
    expect(solved.meals[1]!.without).toBeUndefined();
    expect(scaleOf(solved, 'd')).toBeCloseTo(1.25, 9);
    expect(shareOf(solved, 'person-a', 0, 'dinner')).toBeCloseTo(0.6, 9);
    expect(shareOf(solved, 'person-b', 0, 'dinner')).toBeCloseTo(0.4, 9);
    // 625 g at this scale, of which B's 0.4 is bought.
    expect(itemsForBatch(solved, 'd', recipeMap(bowl), FOODS)[1]!.grams).toBeCloseTo(250, 6);
  });

  it('moves calories to the dish with more protein, no further than needed', () => {
    // Per serving: mince 400 kcal with 40 g, rice 350 kcal with 7 g. 800 kcal, half each: 40 + 8 = 48 g.
    const meat = dish('meat', ['dinner'], [['mince', 400]]);
    const two = person('person-a', {
      dailyKcal: 800,
      proteinMinG: 56,
      slotShares: { breakfast: 0, lunch: 0.5, dinner: 0.5, snack: 0 },
    });
    const plan = week(
      [batch('l', 'rice-dish', 0, 0), batch('d', 'meat', 0, 0)],
      [meal('person-a', 0, 'lunch', 'l'), meal('person-a', 0, 'dinner', 'd')],
    );
    const { plan: solved, problems } = setPortions(plan, [two], recipeMap(meat, rice), FOODS);
    expect(ofDay(problems)).toEqual([]);
    // x x 0.1 + (800 - x) x 0.02 = 56, so 500 kcal of mince and 300 of rice.
    expect(scaleOf(solved, 'd') * 800).toBeCloseTo(500, 3);
    expect(scaleOf(solved, 'l') * 700).toBeCloseTo(300, 3);
  });

  it('asks for less protein on a day with a meal out', () => {
    // Half of 1600 kcal is eaten out, so 48 of 96 g are left: 400 kcal of mince and of rice have 40 + 8.
    const meat = dish('meat', ['dinner'], [['mince', 400]]);
    const one = person('person-a', {
      dailyKcal: 1600,
      proteinMinG: 96,
      slotShares: { breakfast: 0.5, lunch: 0.25, dinner: 0.25, snack: 0 },
    });
    const plan = week(
      [batch('l', 'rice-dish', 0, 0), batch('d', 'meat', 0, 0)],
      [
        { personId: 'person-a', date: day(0), slot: 'breakfast', kind: 'eatenOut', kcalAssumed: 800 },
        meal('person-a', 0, 'lunch', 'l'),
        meal('person-a', 0, 'dinner', 'd'),
      ],
    );
    const { plan: solved, problems } = setPortions(plan, [one], recipeMap(meat, rice), FOODS);
    expect(ofDay(problems)).toEqual([]);
    expect(scaleOf(solved, 'd') * 800).toBeCloseTo(400, 3);
    expect(scaleOf(solved, 'l') * 700).toBeCloseTo(400, 3);
  });

  it('keeps eggs whole and closes the day with the rest', () => {
    // An egg has 53.4 g and 74.76 kcal, a serving is 4 eggs. Breakfast wants 300 kcal, that is 4 eggs: 299.04 kcal.
    const eggs = dish('eggs', ['breakfast'], [['egg', 427.2]]);
    const one = person('person-a', {
      dailyKcal: 1000,
      proteinMinG: 0,
      slotShares: { breakfast: 0.3, lunch: 0.7, dinner: 0, snack: 0 },
    });
    const plan = week(
      [batch('b', 'eggs', 0, 0), batch('l', 'stew', 0, 0)],
      [meal('person-a', 0, 'breakfast', 'b'), meal('person-a', 0, 'lunch', 'l')],
    );
    const all = recipeMap(eggs, stew);
    const { plan: solved, problems } = setPortions(plan, [one], all, FOODS);
    expect(ofDay(problems)).toEqual([]);
    expect(batchItems(eggs, scaleOf(solved, 'b'), FOODS)[0]!.pieces).toBe(4);
    expect(kcalOn(solved, 'person-a', 0, all)).toBeCloseTo(1000, 6);
    expect(mealNutrition(solved, `person-a|${day(0)}|lunch`, all, FOODS, []).kcal).toBeCloseTo(700.96, 6);
  });

  it('is honest about a day with a very large meal out', () => {
    const plan = oneDay(['person-a']);
    plan.meals = plan.meals.filter((one) => one.slot !== 'dinner');
    plan.batches = plan.batches.filter((one) => one.id !== 'd');
    plan.meals.push({
      personId: 'person-a',
      date: day(0),
      slot: 'dinner',
      kind: 'eatenOut',
      kcalAssumed: 2200,
    });
    const { plan: solved, problems } = setPortions(plan, [a()], recipes, FOODS);
    // The smallest portions: 185 + 175 + 120 = 480 kcal, 2680 in all.
    expect(kcalOn(solved, 'person-a', 0, recipes)).toBeCloseTo(2680, 6);
    expect(ofDay(problems)).toEqual([]);
    const over = problems.find((problem) => problem.code === 'dayOver')!;
    expect(over).toMatchObject({ severity: 'warning', personId: 'person-a', date: day(0) });
    expect(over.actual).toBeCloseTo(2680, 6);
    expect(over.limit).toBeCloseTo(2394.75, 6);
  });

  it('fills the plate when even that is too little', () => {
    // Lunch and dinner are skipped, 3 whole eggs are the most: with a fourth the plate has 476 of 400 g.
    // So 160.2 g of egg and 239.8 of radish: 224.28 + 35.97 kcal, and 1.8 servings of porridge.
    const eggs = dish(
      'eggs',
      ['snack'],
      [
        ['egg', 213.6],
        ['radish', 300],
      ],
    );
    const skipped = (slot: Slot): Meal => ({ personId: 'person-a', date: day(0), slot, kind: 'skipped' });
    const plan = week(
      [batch('b', 'porridge', 0, 0), batch('s', 'eggs', 0, 0)],
      [
        meal('person-a', 0, 'breakfast', 'b'),
        skipped('lunch'),
        skipped('dinner'),
        meal('person-a', 0, 'snack', 's'),
      ],
    );
    const all = recipeMap(porridge, eggs);
    const { plan: solved, problems } = setPortions(plan, [a()], all, FOODS);
    expect(ofDay(problems)).toEqual([]);
    const most = 1.8 * 370 + 224.28 + 35.97;
    expect(kcalOn(solved, 'person-a', 0, all)).toBeLessThan(most + 0.1);
    expect(kcalOn(solved, 'person-a', 0, all)).toBeGreaterThan(most - 10);
  });

  it('counts a meal out without an estimate as an ordinary meal', () => {
    const plan = oneDay(['person-a']);
    plan.meals = plan.meals.filter((one) => one.slot !== 'dinner');
    plan.batches = plan.batches.filter((one) => one.id !== 'd');
    plan.meals.push({ personId: 'person-a', date: day(0), slot: 'dinner', kind: 'eatenOut' });
    const { plan: solved } = setPortions(plan, [a()], recipes, FOODS);
    expect(scaleOf(solved, 'b')).toBeCloseTo(0.75, 9);
    expect(scaleOf(solved, 'l')).toBeCloseTo(0.6, 9);
  });

  it('balances the week with the other days', () => {
    // Six days of one dish that is free, and one fixed day 7% above: the week is 1% over at most.
    const one = person('person-a', {
      dailyKcal: 700,
      proteinMinG: 0,
      slotShares: { breakfast: 0, lunch: 0, dinner: 1, snack: 0 },
    });
    const dishes = Array.from({ length: 7 }, (_, n) => ({ ...stew, id: `stew-${n}` }));
    const plan = week(
      dishes.map((recipe, n) => batch(`d${n}`, recipe.id, n === 0 ? 0.6 : 0, n)),
      dishes.map((_, n) => meal('person-a', n, 'dinner', `d${n}`, n === 0 ? 1 : undefined)),
    );
    const keep = { batches: [plan.batches[0]!], meals: [plan.meals[0]!] };
    const { plan: solved, problems } = setPortions(plan, [one], recipeMap(...dishes), FOODS, { keep });
    const kcals = dishes.map((_, n) => scaleOf(solved, `d${n}`) * 1400);
    expect(kcals[0]).toBeCloseTo(840, 6); // fixed, 20% over
    const sum = kcals.reduce((x, y) => x + y);
    expect(sum).toBeGreaterThan(4900);
    expect(sum).toBeLessThanOrEqual(4900 * 1.01);
    for (const kcal of kcals.slice(1)) expect(kcal).toBeGreaterThanOrEqual(700 * 0.97);
    expect(errors(problems)).toEqual([]);
    // 700 kcal a day is an example far below any real target, which is said too.
    expect(problems.map((problem) => problem.code).sort()).toEqual(['dayOver', 'targetLow']);
  });
});

describe('what is fixed', () => {
  // Dinner today for both, and tomorrow's lunch from it.
  const leftovers = recipeMap(...recipes.values(), {
    ...stew,
    leftovers: { days: 1, freezable: false },
  });
  const plan = oneDay(['person-a']);
  plan.batches.push(batch('l1', 'rice-dish', 0, 1));
  plan.meals.push(meal('person-a', 1, 'lunch', 'd'));

  it('a usual breakfast keeps its amount in one batch for both', () => {
    // 1 and 1.5 servings: scale 1.25, shares 0.4 and 0.6.
    const both = oneDay(['person-a', 'person-b']);
    const keep = {
      batches: [batch('b', 'porridge', 1.25, 0)],
      meals: [meal('person-a', 0, 'breakfast', 'b', 0.4), meal('person-b', 0, 'breakfast', 'b', 0.6)],
    };
    const { plan: solved, problems } = setPortions(both, [a(), b()], recipes, FOODS, { keep });
    expect(scaleOf(solved, 'b')).toBe(1.25);
    expect(shareOf(solved, 'person-a', 0, 'breakfast')).toBe(0.4);
    expect(shareOf(solved, 'person-b', 0, 'breakfast')).toBe(0.6);
    // The other meals close the gap: A 2325, B 1570.
    expect(ofDay(problems)).toEqual([]);
    expect(kcalOn(solved, 'person-a', 0, recipes)).toBeCloseTo(2325, 6);
    expect(kcalOn(solved, 'person-b', 0, recipes)).toBeCloseTo(1570, 6);
  });

  it('a cooked batch gives its free meals no more than is left', () => {
    // Scale 1 is 1400 kcal; 0.8 is eaten, so 280 kcal are left for a lunch that wants more.
    const keep = {
      batches: [batch('d', 'stew', 1, 0, { cooked: true })],
      meals: [meal('person-a', 0, 'dinner', 'd', 0.8)],
    };
    const cooked = { ...plan, batches: plan.batches.map((one) => (one.id === 'd' ? keep.batches[0]! : one)) };
    const { plan: solved } = setPortions(cooked, [a()], leftovers, FOODS, { keep });
    expect(scaleOf(solved, 'd')).toBe(1);
    expect(shareOf(solved, 'person-a', 0, 'dinner')).toBe(0.8);
    expect(shareOf(solved, 'person-a', 1, 'lunch')).toBeCloseTo(0.2, 9);
  });

  it('a kept share fixes its batch, a kept meal without one is only not touched up', () => {
    const start = setPortions(plan, [a()], leftovers, FOODS).plan;
    const eaten = start.meals.find((one) => one.slot === 'breakfast')!;
    const { plan: solved } = setPortions(start, [a({ dailyKcal: 2100 })], leftovers, FOODS, {
      keep: { batches: [], meals: [eaten] },
    });
    expect(scaleOf(solved, 'b')).toBe(scaleOf(start, 'b'));
    expect(solved.meals.find((one) => one.slot === 'breakfast')).toEqual(eaten);
    expect(scaleOf(solved, 's')).not.toBeCloseTo(scaleOf(start, 's'), 3);
  });

  it('a kept `without` comes along, also where the plan has none', () => {
    const bowl = dish(
      'bowl',
      ['dinner'],
      [
        ['rice', 200],
        ['radish', 100, 'rp'],
      ],
    );
    const one = person('person-a', {
      dailyKcal: 1400,
      proteinMinG: 0,
      slotShares: { breakfast: 0, lunch: 0, dinner: 1, snack: 0 },
    });
    const plan = week([batch('d', 'bowl', 0, 0)], [meal('person-a', 0, 'dinner', 'd')]);
    const keep = { batches: [], meals: [meal('person-a', 0, 'dinner', 'd', undefined, ['radish'])] };
    const { plan: solved } = setPortions(plan, [one], recipeMap(bowl), FOODS, { keep });
    expect(solved.meals[0]!.without).toEqual(['radish']);
  });

  it('new tastes reach the free meals of a running week, also those from a cooked batch', () => {
    const bowl = dish(
      'bowl',
      ['dinner'],
      [
        ['rice', 200],
        ['radish', 100, 'rp'],
      ],
      { leftovers: { days: 2, freezable: false } },
    );
    const one = (avoids: Person['avoids']) =>
      person('person-a', {
        dailyKcal: 500,
        proteinMinG: 0,
        slotShares: { breakfast: 0, lunch: 0, dinner: 1, snack: 0 },
        avoids,
      });
    const running = week(
      [batch('d', 'bowl', 1.5, 0, { cooked: true })],
      [0, 1, 2].map((n) => meal('person-a', n, 'dinner', 'd', 1 / 3)),
    );
    const { plan: solved, problems } = setPortions(
      running,
      [one([{ what: { ingredientId: 'radish' }, when: 'always' }])],
      recipeMap(bowl),
      FOODS,
      { from: day(1) },
    );
    expect(solved.meals.map((one) => one.without)).toEqual([undefined, ['radish'], ['radish']]);
    expect(solved.meals[0]).toEqual(running.meals[0]);
    // The past plate is named, and stays an error.
    expect(problems.filter((problem) => problem.code === 'avoided').map((problem) => problem.date)).toEqual([
      day(0),
    ]);
  });
});

describe('random weeks', () => {
  it('solves at least 95% of those known to be solvable, by two checks', { timeout: 60_000 }, () => {
    const seeds = SOLVABLE_SEEDS.slice(0, runs(SOLVABLE_SEEDS.length));
    let solved = 0;
    for (const seed of seeds) {
      const { people, plan } = randomWeek(seed, { avoided: 3, guests: true, mealsOut: true });
      const result = setPortions(plan, people, poolRecipes, poolIngredients);
      if (errors(result.problems).length > 0) continue;
      solved++;
      if (plan.meals.every((one) => one.kind === 'batch') && result.problems.length === 0)
        expect(simpleCheck(result.plan, people, poolRecipes, poolIngredients), `seed ${seed}`).toEqual([]);
    }
    expect(solved / seeds.length).toBeGreaterThanOrEqual(0.95);
  });

  it(
    'never moves what is fixed, never changes its input and never loses a number',
    { timeout: 60_000 },
    () => {
      for (let seed = 1; seed <= runs(200); seed++) {
        const { people, plan } = randomWeek(seed, { avoided: 2, guests: true, mealsOut: true });
        const portioner = createPortioner(people, poolRecipes, poolIngredients);
        const before = structuredClone({ people, plan });
        const first = portioner.solve(plan);
        expect({ people, plan }).toEqual(before);
        expect(portioner.solve(plan)).toEqual(first);
        expect(createPortioner(people, poolRecipes, poolIngredients).solve(plan)).toEqual(first);
        expect(JSON.stringify(first)).not.toMatch(/null|NaN/);

        const shares = new Map<string, number>();
        for (const one of first.plan.meals)
          if (one.batchId) shares.set(one.batchId, (shares.get(one.batchId) ?? 0) + one.share!);
        for (const guest of first.plan.guests)
          shares.set(
            guest.batchId,
            shares.get(guest.batchId)! + guest.servings / (2 * scaleOf(first.plan, guest.batchId)),
          );
        for (const share of shares.values()) expect(share).toBeLessThanOrEqual(1 + 1e-9);

        // Midweek, with a changed target: the days before stay to the last digit.
        const from = day(3);
        const changed = people.map((one) => ({ ...one, dailyKcal: one.dailyKcal + 150 }));
        const { plan: later } = setPortions(first.plan, changed, poolRecipes, poolIngredients, { from });
        const past = (one: Meal) => one.date < from;
        expect(later.meals.filter(past)).toEqual(first.plan.meals.filter(past));
        expect(later.batches.filter((one) => one.cookDate < from)).toEqual(
          first.plan.batches.filter((one) => one.cookDate < from),
        );
      }
    },
  );

  it('ends and complains, whichever number is none', { timeout: 60_000 }, () => {
    const values = [NaN, Infinity, -1, 1e12, 1e-12];
    for (let seed = 1; seed <= runs(300); seed++) {
      const random = rng(seed);
      const { people, plan } = randomWeek(seed, { guests: true, mealsOut: true });
      const value = values[Math.floor(random() * values.length)]!;
      const used = plan.batches[Math.floor(random() * plan.batches.length)]!;
      const recipe = structuredClone(poolRecipes.get(used.recipeId)!);
      const row = recipe.items[Math.floor(random() * recipe.items.length)]!;
      const food = structuredClone(poolIngredients.get(row.ingredientId)!);
      const damage = [
        () => (row.grams = value),
        () => (food.per100g.kcal = value),
        () => (food.per100g.protein = value),
        () => (food.edibleShare = value),
        () => (food.cookedFactor = value),
        () => (food.gramsPerPiece = value),
        () => (food.packs = [{ grams: value, label: 'pack' }]),
        () => plan.guests.push({ date: used.cookDate, slot: 'dinner', batchId: used.id, servings: value }),
        () =>
          plan.meals.push({
            personId: 'person-a',
            date: day(0),
            slot: 'lunch',
            kind: 'eatenOut',
            kcalAssumed: value,
          }),
        () => (people[0]!.dailyKcal = value),
      ];
      damage[Math.floor(random() * damage.length)]!();
      const recipesNow = new Map(poolRecipes).set(recipe.id, recipe);
      const foodsNow = new Map(poolIngredients).set(food.id, food);
      const { problems } = setPortions(plan, people, recipesNow, foodsNow);
      // Next to nothing of a food is unusual, but it can be calculated with.
      if (value === 1e-12) continue;
      expect(
        errors(problems).map((problem) => problem.code),
        `seed ${seed}`,
      ).toContain('badInput');
    }
  });

  it('copes with an empty week, a target that cannot be planned and an unknown dish', () => {
    expect(JSON.stringify(setPortions(week([], []), [a()], recipes, FOODS))).not.toMatch(/NaN|null/);
    const bad = setPortions(oneDay(['person-a']), [a({ bufferKcal: 2100 })], recipes, FOODS);
    expect(bad.problems).toContainEqual({ code: 'badInput', severity: 'error', personId: 'person-a' });
    const plan = oneDay(['person-a']);
    plan.batches[0]!.recipeId = 'gone';
    plan.batches[0]!.scale = 1;
    const { problems } = setPortions(plan, [a()], recipes, FOODS);
    expect(problems).toContainEqual({
      code: 'unknownId',
      severity: 'error',
      batchId: 'b',
      recipeId: 'gone',
    });
  });

  it('is fast enough for hundreds of tries', { timeout: 60_000 }, () => {
    // The budget is 0.2 s for 250. Ten times that, in the best of five rounds, only fails when
    // something has become slower by an order of magnitude, not when the computer is busy.
    const tries = Array.from({ length: 250 }, (_, n) => {
      const { people, plan } = randomWeek(n + 1, { avoided: 3, guests: true, mealsOut: true });
      return { plan, portioner: createPortioner(people, poolRecipes, poolIngredients) };
    });
    const budget = 200;
    let best = Infinity;
    for (let round = 0; round < 5 && best > budget; round++) {
      const start = performance.now();
      for (const { plan, portioner } of tries) portioner.solve(plan);
      best = Math.min(best, performance.now() - start);
    }
    expect(best).toBeLessThan(10 * budget);
  });
});
