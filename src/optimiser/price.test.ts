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
const priced = (plan: WeekPlan, more: Partial<OptimiseInput> = {}, kept: Id[] = []) =>
  priceWeek(openWorld({ ...base, ...more }), plan, [0], new Set(kept));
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

describe('a dish that lacks something', () => {
  const isPlain = (id: Id) => !base.ingredients.get(id)!.stockUp;
  /** What is eaten raw in it does not last six days and is no garnish that could wait for the day. */
  const fresh = [...base.recipes.values()].flatMap(({ id, items }) => {
    const found = items.find(({ ingredientId, raw, plate }) => {
      const { keepsDays, rawAnimal } = base.ingredients.get(ingredientId)!;
      return raw && !plate && !rawAnimal && keepsDays.closed < 6;
    });
    return found && items.every((row) => isPlain(row.ingredientId)) ? [{ id, food: found.ingredientId }] : [];
  })[0]!;

  it('is not possible if it was only chosen here, and bought on the day if it was there before', () => {
    const plan = weekWith(fresh.id, 5);
    const chosen = priced(plan);
    expect(chosen.problems).toContainEqual(
      expect.objectContaining({ code: 'notFresh', severity: 'error', ingredientId: fresh.food }),
    );
    expect(chosen.later).toEqual([]);
    const kept = priced(plan, {}, ['pot']);
    expect(errors(kept.problems)).toEqual([]);
    expect(kept.later).toMatchObject([{ ingredientId: fresh.food, firstUse: addDays(base.weekStart, 5) }]);
  });

  it('before the trip is an error if it was only chosen here, or if that is raw meat', () => {
    const more = { tripDay: addDays(base.weekStart, 2) };
    const plan = weekWith(dinnerWith('beef-mince').id, 0);
    const closed = (kept: Id[]) =>
      priced(plan, more, kept)
        .problems.filter((problem) => problem.code === 'shopsClosed')
        .map(({ ingredientId, severity }) => [ingredientId, severity] as const);
    const chosen = closed([]);
    expect(chosen.length).toBeGreaterThan(2);
    expect(chosen.every(([, severity]) => severity === 'error')).toBe(true);
    const kept = closed(['pot']);
    expect(kept.map(([id]) => id)).toEqual(chosen.map(([id]) => id));
    for (const [id, severity] of kept)
      expect(severity, id).toBe(base.ingredients.get(id!)!.rawAnimal ? 'error' : 'warning');
    expect(new Set(kept.map(([, severity]) => severity)).size).toBe(2);
  });
});

describe('what the week before left for this trip', () => {
  it('is bought also if no dish here uses it, and on top of what one uses', () => {
    const plan = weekWith(dinnerWith('beef-mince').id, 0);
    const alone = priced(plan);
    const grams = (one: ReturnType<typeof priced>, id: Id) =>
      one.lines.find((line) => line.ingredientId === id)?.neededGrams ?? 0;
    const other = [...base.ingredients.values()].find(
      (food) => food.aisle === 'grains' && !food.stockUp && grams(alone, food.id) === 0,
    )!.id;
    const carried = [other, 'beef-mince'].map((ingredientId) => ({
      ingredientId,
      grams: 730,
      firstUse: base.weekStart,
    }));
    const found = priced(plan, { carried });
    expect(errors(found.problems)).toEqual([]);
    expect(grams(found, other)).toBe(730);
    expect(grams(found, 'beef-mince')).toBeCloseTo(grams(alone, 'beef-mince') + 730, 6);
  });
});

describe('the freezer', () => {
  it('does not promise the same room to food from home and to what is bought', () => {
    // Mince from home has to be frozen before the trip, chicken after it: each fits, but not both.
    const trip = addDays(base.weekStart, 2);
    const grams = { home: 0, bought: 0 };
    const [mince, chicken] = ['beef-mince', 'chicken-breast'].map((id) => dinnerWith(id).id) as [Id, Id];
    const [first, second] = [weekWith(mince, 4), weekWith(chicken, 5)];
    const plan: WeekPlan = {
      ...first,
      batches: [...first.batches, { ...second.batches[0]!, id: 'second' }],
      meals: [...first.meals, ...second.meals.map((one) => ({ ...one, batchId: 'second' }))],
    };
    const stock: OptimiseInput['stock'] = [
      {
        id: 'home',
        ingredientId: 'beef-mince',
        grams: 2500,
        opened: false,
        useBy: addDays(base.today, 1),
        place: 'fridge',
        level: 'exact',
      },
    ];
    const at = (freezerGrams: number) => priced(plan, { stock, tripDay: trip, freezerGrams });
    const roomy = at(20_000);
    expect(errors(roomy.problems)).toEqual([]);
    grams.home = at(20_000).uses.reduce((sum, one) => sum + one.grams, 0);
    grams.bought = roomy.lines.find((line) => line.ingredientId === 'chicken-breast')!.neededGrams;
    expect(grams.home).toBeGreaterThan(0);
    expect(roomy.freezerUsed).toBeGreaterThan(grams.bought);
    const tight = at(Math.ceil(roomy.freezerUsed) - 50);
    // It names the food and the dish, so that the search can look for weeks without it.
    expect(tight.problems).toContainEqual(
      expect.objectContaining({
        code: 'freezerFull',
        severity: 'error',
        ingredientId: 'chicken-breast',
        recipeId: chicken,
      }),
    );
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
