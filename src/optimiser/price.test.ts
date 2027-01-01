// privacy: sample-data
// One dish on one day: what is bought now, what goes into the freezer, and what is left for later. And how
// well the quick amounts agree with the exact ones.
import { describe, expect, it } from 'vitest';
import { addDays } from '../domain/dates.ts';
import type { Id, OptimiseInput, WeekPlan } from '../domain/types.ts';
import { runs } from '../logic/test/random-week.ts';
import { dishesOf } from './explain.ts';
import { createModel, createState, patternOf } from './model.ts';
import { priceWeek } from './price.ts';
import { setTo } from './search.ts';
import { compare } from './shops.ts';
import { TIERS } from './limits.ts';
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
