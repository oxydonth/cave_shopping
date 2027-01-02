// privacy: sample-data
// One dish on one day: what is bought now, what goes into the freezer, and what is left for later. And how
// well the quick amounts agree with the exact ones.
import { describe, expect, it } from 'vitest';
import { addDays } from '../domain/dates.ts';
import { rng } from '../domain/random.ts';
import type { Id, OptimiseInput, Slot, WeekPlan } from '../domain/types.ts';
import { buildWeek } from '../logic/build.ts';
import { runs } from '../logic/test/random-week.ts';
import { dishesOf } from './explain.ts';
import { createModel, createState, patternOf } from './model.ts';
import { priceWeek, tastes } from './price.ts';
import { setTo } from './search.ts';
import { compare } from './shops.ts';
import { REPEATED, TIERS } from './limits.ts';
import { invented } from './test/data.ts';
import { openWorld } from './world.ts';

const base = invented(9001, { shops: 2, home: 0, known: [1, 1], offers: 0 }).input;
/** A dinner with this food, and without anything that only a speciality shop sells. */
const dinnerWith = (id: Id) =>
  [...base.recipes.values()].find(
    ({ slots, items }) =>
      slots.includes('dinner') &&
      items.some((row) => row.ingredientId === id) &&
      items.every((row) => !base.ingredients.get(row.ingredientId)!.stockUp),
  )!;
/** A week with nothing but this dish, for everybody, cooked on a day of the week from 0 to 6. */
const weekWith = (recipeId: Id, day: number): WeekPlan => {
  const date = addDays(base.weekStart, day);
  return {
    id: base.id,
    weekStart: base.weekStart,
    shoppingDay: base.shoppingDay,
    batches: [{ id: 'pot', recipeId, scale: 1, cookDate: date }],
    meals: base.people.map((person) => ({
      personId: person.id,
      date,
      slot: 'dinner',
      kind: 'batch',
      batchId: 'pot',
      share: 1 / base.people.length,
    })),
    guests: [],
  };
};
const priced = (plan: WeekPlan, more: Partial<OptimiseInput> = {}) =>
  priceWeek(openWorld({ ...base, ...more }), plan, [0], new Set());
const errors = (problems: ReturnType<typeof priced>['problems']) =>
  problems.filter((problem) => problem.severity === 'error').map((problem) => problem.code);

describe('meat that does not last until its day', () => {
  const dish = dinnerWith('beef-mince').id;
  const bought = (one: ReturnType<typeof priced>) =>
    one.lines.find((line) => line.ingredientId === 'beef-mince');

  it('is left for the next trip if it is for dinner on that day, whatever the freezer holds', () => {
    for (const freezerGrams of [0, 1000, 3000]) {
      const found = priced(weekWith(dish, 6), { freezerGrams });
      expect(errors(found.problems)).toEqual([]);
      expect(bought(found)).toBeUndefined();
      const [need] = found.later.filter((one) => one.ingredientId === 'beef-mince');
      expect(need).toMatchObject({ firstUse: addDays(base.weekStart, 6) });
      const usual = openWorld(base).foodOf('beef-mince').usual;
      expect(found.laterCents).toBeGreaterThanOrEqual(Math.round(need!.grams * usual));
      expect(found.foodCostCents).toBeGreaterThanOrEqual(found.laterCents);
    }
  });

  it('is frozen one day earlier, and not possible without a freezer', () => {
    const roomy = priced(weekWith(dish, 5), { freezerGrams: 3000 });
    expect(errors(roomy.problems)).toEqual([]);
    expect(bought(roomy)!.neededGrams).toBeGreaterThan(0);
    expect(roomy.later).toEqual([]);
    expect(roomy.freezerUsed).toBeGreaterThanOrEqual(bought(roomy)!.neededGrams - 1e-6);
    expect(errors(priced(weekWith(dish, 5), { freezerGrams: 0 }).problems)).not.toEqual([]);
  });

  it('is simply bought for the next day', () => {
    const found = priced(weekWith(dish, 0), { freezerGrams: 0 });
    expect(errors(found.problems)).toEqual([]);
    expect(bought(found)!.neededGrams).toBeGreaterThan(0);
    expect(found).toMatchObject({ later: [], freezerUsed: 0 });
  });
});

describe('frozen goods', () => {
  const isFrozen = (id: Id) => base.ingredients.get(id)!.aisle === 'frozen';
  /** One dinner for each of so many frozen foods, on one day after the other. */
  const dishes = [
    ...new Map(
      [...base.recipes.values()].flatMap((recipe) => {
        const frozen = recipe.items.filter((row) => isFrozen(row.ingredientId));
        const isPlain = recipe.items.every((row) => !base.ingredients.get(row.ingredientId)!.stockUp);
        return frozen.length === 1 && isPlain ? [[frozen[0]!.ingredientId, recipe.id] as const] : [];
      }),
    ).values(),
  ];
  const weekOf = (count: number): WeekPlan => {
    const weeks = dishes.slice(0, count).map((id, day) => {
      const { batches, meals } = weekWith(id, day);
      return {
        batches: batches.map((batch) => ({ ...batch, id: id, scale: 0.5 })),
        meals: meals.map((meal) => ({ ...meal, batchId: id })),
      };
    });
    return {
      ...weekWith(dishes[0]!, 0),
      batches: weeks.flatMap((week) => week.batches),
      meals: weeks.flatMap((week) => week.meals),
    };
  };

  it('must fit together, not only one by one', () => {
    expect(dishes.length).toBeGreaterThanOrEqual(3);
    const count = Math.min(dishes.length, 6);
    const roomy = priced(weekOf(count), { freezerGrams: 20_000 });
    expect(errors(roomy.problems)).toEqual([]);
    const world = openWorld(base);
    const packs = roomy.lines.filter((line) => isFrozen(line.ingredientId));
    const rooms = packs.map(
      (line) =>
        world.foodOf(line.ingredientId).room *
        line.packs.reduce((sum, one) => sum + one.grams * one.count, 0),
    );
    expect(packs.length).toBeGreaterThanOrEqual(3);
    const together = rooms.reduce((sum, one) => sum + one, 0);
    expect(roomy.freezerUsed).toBeGreaterThanOrEqual(together - 1e-6);

    const limit = Math.max(...rooms);
    for (const freezerGrams of [limit, Math.floor(roomy.freezerUsed) - 1]) {
      const found = priced(weekOf(count), { freezerGrams });
      if (found.freezerUsed > freezerGrams) expect(errors(found.problems)).toContain('freezerFull');
    }
    const tight = priced(weekOf(count), { freezerGrams: limit });
    expect(errors(tight.problems)).toContain('freezerFull');
  });
});

type Meal = WeekPlan['meals'][number];

describe('the cents for taste and variety', () => {
  const dish = [...base.recipes.values()].find(
    ({ slots }) => slots.includes('breakfast') && slots.includes('snack'),
  )!;
  const [one, two] = base.people.map((person) => person.id) as [Id, Id];
  const pot = (id: Id, day: number) => ({
    id,
    recipeId: dish.id,
    scale: 1,
    cookDate: addDays(base.weekStart, day),
  });
  const meal = (personId: Id, day: number, slot: Slot, batchId: Id): Meal => ({
    personId,
    date: addDays(base.weekStart, day),
    slot,
    kind: 'batch',
    batchId,
    share: 0.5,
  });
  const weekOf = (batches: WeekPlan['batches'], meals: Meal[]): WeekPlan => ({
    ...weekWith(dish.id, 0),
    batches,
    meals,
  });
  const world = openWorld(base);

  it('do not depend on which meal is listed first', () => {
    const pots = [pot('first', 0), pot('second', 1)];
    const breakfasts = [meal(one, 0, 'breakfast', 'first'), meal(one, 1, 'breakfast', 'second')];
    const snack = meal(two, 0, 'snack', 'first');
    // The same breakfast on two days is one place, and the snack another one.
    const once = tastes(world, weekOf(pots, breakfasts));
    for (const batches of [pots, [...pots].reverse()])
      for (const meals of [
        [...breakfasts, snack],
        [snack, ...breakfasts],
        [...breakfasts].reverse().concat(snack),
      ])
        expect(tastes(world, weekOf(batches, meals))).toBe(2 * once + REPEATED);
  });

  it('are the same for a whole week in any order', () => {
    for (let seed = 9021; seed < 9041; seed++) {
      const built = buildWeek({ ...world.week, seed });
      if (!('plan' in built)) throw new Error(`No week: ${seed}`);
      const { plan } = built;
      const random = rng(seed);
      const meals = plan.meals
        .map((one) => ({ one, at: random() }))
        .sort((a, b) => a.at - b.at)
        .map(({ one }) => one);
      const other = priced({ ...plan, meals, batches: [...plan.batches].reverse() });
      expect(other.scoreCents, `seed ${seed}`).toBe(priced(plan).scoreCents);
    }
  });
});

describe('the quick amounts', () => {
  it('agree with the real portions within 5% of the food cost', { timeout: 300_000 }, () => {
    const differences: number[] = [];
    for (let seed = 9101; differences.length < runs(100); seed++) {
      const given = invented(seed, { shops: 1 }).input;
      const { best } = compare(given, { tier: TIERS.small, solves: { leading: 1, other: 1 } }).result;
      if (!best) continue;
      const world = openWorld(given);
      const pattern = patternOf(world, best.plan);
      const state = createState(createModel(world, pattern), [0]);
      setTo(state, dishesOf(world, pattern));
      // Both scores hold the same taste; only the amounts differ.
      differences.push(Math.abs(state.score() - best.scoreCents) / best.foodCostCents);
    }
    differences.sort((a, b) => a - b);
    expect(differences[differences.length >> 1]).toBeLessThanOrEqual(0.05);
  });
});
