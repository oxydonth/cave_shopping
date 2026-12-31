// privacy: sample-data. Invented households.
// A dish that this phone does not know: from a newer app, or an own recipe that has not arrived yet.
// Everything that takes a plan goes on with the rest, leaves that dish alone and names it. Random weeks;
// what is expected comes from the same week without the dish, or with a meal out in its place.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../../data/ingredients/index.ts';
import { recipes } from '../../data/recipes/index.ts';
import { addDays } from '../../domain/dates.ts';
import { rng } from '../../domain/random.ts';
import type {
  Batch,
  Id,
  Label,
  ListItem,
  Meal,
  Recipe,
  Slot,
  StockItem,
  WeekPlan,
} from '../../domain/types.ts';
import { buildWeek } from '../../logic/build.ts';
import { eatOut } from '../../logic/eatOut.ts';
import { couple, dayAt, runningWeek, type Running } from '../../logic/test/outings.ts';
import { runs } from '../../logic/test/random-week.ts';
import type { Snapshot } from '../port.ts';
import { deriveAll, toFreeze } from './deriveList.ts';
import {
  allocate,
  createPortioner,
  fitFor,
  mealKey,
  needs,
  setPortions,
  SLOTS,
  stockAfterCooking,
  unknownDishes,
  validateWeek,
} from './logic.ts';
import { swapCandidates } from './swapCandidates.ts';

const LABELS: Label[][] = [[], [], ['lactose'], ['gluten'], ['egg']];

interface Case extends Running {
  name: string;
  seed: number;
  n: number;
  next: WeekPlan;
  /** Without the dishes that nobody here knows. */
  known: ReadonlyMap<Id, Recipe>;
  /** Of this plan, cooked or not. */
  lost: Batch[];
}
const later = (plan: WeekPlan): WeekPlan => ({
  id: 'next',
  weekStart: addDays(plan.weekStart, 7),
  shoppingDay: addDays(plan.shoppingDay, 7),
  batches: plan.batches.map(({ id, recipeId, scale, cookDate }) => ({
    id: `next-${id}`,
    recipeId,
    scale,
    cookDate: addDays(cookDate, 7),
  })),
  meals: plan.meals.map((meal) => ({
    ...meal,
    date: addDays(meal.date, 7),
    ...(meal.batchId !== undefined && { batchId: `next-${meal.batchId}` }),
  })),
  guests: [],
});

function anyCase(seed: number): Case {
  const random = rng(seed * 131);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const n = Math.floor(random() * 7);
  const excludedLabels = pick(LABELS);
  const people = couple({ excludedLabels }, { excludedLabels: pick(LABELS) });
  const { plan, ctx } = runningWeek(1 + (seed % 40), dayAt(n), random() < 0.6, { people });
  const next = later(runningWeek(41 + (seed % 40), dayAt(-1), false, { people }).plan);
  const where = pick(['this', 'other', 'both'] as const);
  const gone = new Set<Id>();
  // Cooked or not; one still to be eaten on this day more often.
  if (where !== 'other') {
    const today = plan.meals.filter((meal) => meal.date === dayAt(n) && meal.kind === 'batch');
    const id = random() < 0.5 && today.length > 0 ? pick(today).batchId : pick(plan.batches).id;
    gone.add(plan.batches.find((batch) => batch.id === id)!.recipeId);
  }
  if (where !== 'this') gone.add(pick(next.batches).recipeId);
  const known = new Map([...recipes].filter(([id]) => !gone.has(id)));
  const lost = plan.batches.filter((batch) => gone.has(batch.recipeId));
  const context = { ...ctx, recipes: known, open: [next] };
  return { plan, ctx: context, name: `case ${seed} ${where}`, seed, n, next, known, lost };
}
const without = (plan: WeekPlan, known: ReadonlyMap<Id, Recipe>): WeekPlan => ({
  ...plan,
  batches: plan.batches.filter((batch) => known.has(batch.recipeId)),
});
/** Everybody who would eat an unknown dish eats out. */
const outInstead = (plan: WeekPlan, lost: readonly Batch[]): WeekPlan => {
  const ids = new Set(lost.map((batch) => batch.id));
  return {
    ...plan,
    batches: plan.batches.filter((batch) => !ids.has(batch.id)),
    meals: plan.meals.map((meal) => (ids.has(meal.batchId ?? '') ? asOut(meal) : meal)),
  };
};
const asOut = ({ personId, date, slot }: Meal): Meal => ({ personId, date, slot, kind: 'eatenOut' });

const cases = Array.from({ length: runs(300) }, (_, at) => anyCase(at + 1));
const each = (check: (one: Case) => void, every = 1) => {
  for (const one of cases) {
    if (one.seed % every !== 0) continue;
    try {
      check(one);
    } catch (error) {
      if (error instanceof Error) error.message = `${one.name}: ${error.message}`;
      throw error;
    }
  }
};
/** Dishes and portions of the unknown pots are as they were. */
function expectUntouched(next: WeekPlan, plan: WeekPlan, lost: readonly Batch[], from = ''): void {
  for (const { id, recipeId, scale, cookDate } of lost) {
    if (cookDate < from) continue;
    expect(next.batches.find((batch) => batch.id === id)).toMatchObject({ recipeId, scale, cookDate });
    const mealsOf = (week: WeekPlan) =>
      week.meals.filter((meal) => meal.batchId === id).sort((a, b) => mealKey(a).localeCompare(mealKey(b)));
    expect(mealsOf(next)).toEqual(mealsOf(plan));
  }
}
/** Nobody gets a known dish that they must not have. */
function expectStrict(next: WeekPlan, { ctx, known }: Case): void {
  const potOf = new Map(next.batches.map((batch) => [batch.id, batch]));
  for (const meal of next.meals) {
    const recipe = known.get(potOf.get(meal.batchId ?? '')?.recipeId ?? '');
    if (!recipe) continue;
    const person = ctx.people.find((one) => one.id === meal.personId)!;
    expect(fitFor(recipe, person, ingredients).fits, `${recipe.id} ${mealKey(meal)}`).toBe(true);
  }
}
const dishAt = (plan: WeekPlan) => {
  const dishOf = new Map(plan.batches.map((batch) => [batch.id, batch.recipeId]));
  return new Map(plan.meals.map((meal) => [mealKey(meal), dishOf.get(meal.batchId ?? '') ?? meal.kind]));
};

describe('beside dishes that nobody here knows', { timeout: 60_000 }, () => {
  it('has them in both plans, cooked and still to come', () => {
    expect(cases.some(({ lost }) => lost.some((batch) => batch.cooked))).toBe(true);
    expect(cases.some(({ lost }) => lost.some((batch) => !batch.cooked))).toBe(true);
    expect(cases.some(({ lost }) => lost.length === 0)).toBe(true);
  });

  it('allocates the food of all others as without them, and names them', () => {
    each(({ plan, ctx, known, next }) => {
      const { stock, today, freezerGrams } = ctx;
      const opts = { open: [next], freezerGrams };
      const { unknown, ...found } = allocate(plan, stock, known, ingredients, today, opts);
      const { unknown: none, ...expected } = allocate(
        without(plan, known),
        stock,
        recipes,
        ingredients,
        today,
        { ...opts, open: [without(next, known)] },
      );
      expect(found).toEqual(expected);
      expect(none).toEqual([]);
      expect(needs(plan, stock, known, ingredients, today, opts)).toEqual(expected.needs);
      const missing = [next, plan].flatMap((week) =>
        week.batches
          .filter((batch) => !known.has(batch.recipeId) && !batch.cooked && batch.cookDate >= today)
          .map((batch) => ({
            planId: week.id,
            batchId: batch.id,
            recipeId: batch.recipeId,
            cookDate: batch.cookDate,
          })),
      );
      expect(unknown).toEqual(missing);
      expect(unknownDishes([next, plan], known, ingredients, today)).toEqual(missing);
    });
  });

  it('takes nothing out of the stock for them, and says that it is not known', () => {
    each(({ plan, ctx, known, next, lost }) => {
      for (const { id } of lost) {
        const open = [next];
        expect(stockAfterCooking(plan, id, ctx.stock, known, ingredients, ctx.today, { open })).toEqual(
          ctx.stock,
        );
        const { unknown } = allocate(plan, ctx.stock, known, ingredients, ctx.today, { open, batchId: id });
        expect(unknown.map((one) => one.batchId)).toContain(id);
      }
    });
  });

  it('checks the week: names them in both plans, and all others as with a meal out in their place', () => {
    each(({ plan, ctx, known, next, lost }) => {
      const check = (week: WeekPlan) =>
        validateWeek(week, ctx.people, known, ingredients, { ...ctx, from: ctx.today });
      const problems = check(plan);
      const named = new Set(
        problems.filter(({ code }) => code === 'unknownId').map(({ batchId }) => batchId),
      );
      const coming = next.batches.filter((batch) => !known.has(batch.recipeId));
      expect([...named].sort()).toEqual([...lost, ...coming].map(({ id }) => id).sort());
      const isOther = (problem: { code: string }) => problem.code !== 'unknownId';
      expect(problems.filter(isOther)).toEqual(check(outInstead(plan, lost)).filter(isOther));
    });
  });

  it('sets the portions of all others as with a meal out in their place', () => {
    each(({ plan, ctx, known, lost }) => {
      const ids = new Set(lost.map((batch) => batch.id));
      const opts = { from: ctx.today };
      const portioner = createPortioner(ctx.people, known, ingredients);
      const expected = portioner.solve(outInstead(plan, lost), opts).plan;
      for (const { plan: found } of [
        portioner.solve(plan, opts),
        setPortions(plan, ctx.people, known, ingredients, opts),
      ]) {
        expectUntouched(found, plan, lost);
        expect(found.batches.filter((batch) => !ids.has(batch.id))).toEqual(expected.batches);
        expect(found.meals.filter((meal) => !ids.has(meal.batchId ?? ''))).toEqual(
          expected.meals.filter((_, at) => !ids.has(plan.meals[at]!.batchId ?? '')),
        );
      }
    });
  });

  it('builds the rest of the week around them, also while the shops are closed', () => {
    let found = 0;
    let all = 0;
    each((one) => {
      const { plan, ctx, lost, n } = one;
      // What is cooked or over, and the unknown dishes, chosen again.
      const ids = new Set(lost.map((batch) => batch.id));
      const kept = new Set(ctx.keep.meals.map(mealKey));
      const chosen = plan.meals.filter((meal) => ids.has(meal.batchId ?? '') && !kept.has(mealKey(meal)));
      const pots = lost.filter((batch) => !ctx.keep.batches.some(({ id }) => id === batch.id));
      const keep = {
        batches: [...ctx.keep.batches, ...pots],
        meals: [...ctx.keep.meals, ...chosen],
      };
      for (const nextOpenDay of [undefined, dayAt(n + 1)]) {
        const input = { ...ctx, keep, ...(nextOpenDay && { nextOpenDay }) };
        const result = buildWeek(input);
        const week = 'plan' in result ? result.plan : result.closest;
        all++;
        if ('plan' in result) found++;
        expectUntouched(week, plan, lost);
        expectStrict(week, one);
        const before = dishAt(plan);
        const after = dishAt(week);
        for (const meal of keep.meals) expect(after.get(mealKey(meal))).toBe(before.get(mealKey(meal)));
      }
    }, 3);
    // An unknown dish is no reason to find no week.
    expect(found / all).toBeGreaterThan(0.8);
  });

  it('eats out as with a meal out in their place, whoever eats the unknown dish', () => {
    let hit = 0;
    let smaller = 0;
    each((one) => {
      const { plan, ctx, lost, n, seed } = one;
      const ids = new Set(lost.map((batch) => batch.id));
      let who = [['person-a'], ['person-b'], ['person-a', 'person-b']][seed % 3]!;
      let slots: Slot[] = seed % 5 === 0 ? ['breakfast', 'lunch', 'snack', 'dinner'] : ['dinner'];
      let date = dayAt(Math.min(6, n + (seed % 2)));
      // Mostly on a day of an unknown dish: at that meal, or at another one.
      const pots = new Set(lost.filter((batch) => !batch.cooked).map((batch) => batch.id));
      const there = plan.meals.filter((meal) => pots.has(meal.batchId ?? '') && meal.date >= ctx.today);
      const aim = there[seed % Math.max(1, there.length)];
      if (aim && seed % 4 !== 0) {
        ({ date } = aim);
        if (seed % 4 !== 3) slots = [aim.slot];
        if (seed % 4 === 1) who = [aim.personId];
      }
      const isOut = (meal: Meal) =>
        who.includes(meal.personId) && meal.date === date && slots.some((slot) => slot === meal.slot);
      const run = (week: WeekPlan) => {
        const keep = {
          batches: ctx.keep.batches.filter((batch) => week.batches.some(({ id }) => id === batch.id)),
          meals: week.meals.filter((meal) => ctx.keep.meals.some((old) => mealKey(old) === mealKey(meal))),
        };
        return eatOut(week, who, date, slots, 'eatenOut', {}, { ...ctx, keep }).options;
      };
      const options = run(plan);
      expect(options.length).toBeGreaterThan(0);
      const isHit = plan.meals.some((meal) => isOut(meal) && ids.has(meal.batchId ?? ''));
      if (isHit) hit++;
      for (const { plan: next, problems } of options) {
        expectStrict(next, one);
        expect(next.meals.map(mealKey).sort()).toEqual(plan.meals.map(mealKey).sort());
        for (const { id } of lost)
          if (plan.meals.some((meal) => meal.batchId === id && !isOut(meal)))
            expect(
              problems.some(
                (problem) =>
                  problem.code === 'unknownId' && problem.batchId === id && problem.severity === 'warning',
              ),
            ).toBe(true);
        // No more of it is cooked than is eaten.
        for (const id of pots) {
          const eating = next.meals.filter((meal) => meal.batchId === id);
          const { scale } = next.batches.find((batch) => batch.id === id) ?? { scale: 0 };
          // Of a pot that somebody has eaten from today the amount is a fact.
          const first = Math.min(...slots.map((slot) => SLOTS.indexOf(slot)));
          const isBegun = plan.meals.some(
            (meal) =>
              meal.batchId === id &&
              meal.date === ctx.today &&
              (date !== ctx.today || SLOTS.indexOf(meal.slot) < first),
          );
          if (eating.length === 0 || isBegun) continue;
          smaller += eating.length < plan.meals.filter((meal) => meal.batchId === id).length ? 1 : 0;
          const guests = next.guests.filter((guest) => guest.batchId === id);
          const eaten =
            eating.reduce((sum, meal) => sum + meal.share!, 0) +
            guests.reduce((sum, guest) => sum + guest.servings / (2 * scale), 0);
          expect(eaten).toBeCloseTo(1, 6);
        }
        // Whoever still eats the unknown dish gets as much of it as before.
        const grams = (week: WeekPlan, meal: Meal) =>
          meal.share! * week.batches.find(({ id }) => id === meal.batchId)!.scale;
        for (const meal of plan.meals) {
          if (!ids.has(meal.batchId ?? '') || isOut(meal)) continue;
          const now = next.meals.find((other) => mealKey(other) === mealKey(meal))!;
          expect(now.batchId).toBe(meal.batchId);
          expect(grams(next, now)).toBeCloseTo(grams(plan, meal), 9);
        }
      }
      // The other dishes change exactly as if there were a meal out.
      const dishes = (list: typeof options) =>
        list.map(({ plan: next }) =>
          [...dishAt(next)].filter(([key]) => {
            const old = plan.meals.find((meal) => mealKey(meal) === key)!;
            return !ids.has(old.batchId ?? '');
          }),
        );
      const [best] = dishes(options);
      if (!isHit) expect(best).toEqual(dishes(run(outInstead(plan, lost)))[0]);
    });
    expect(hit).toBeGreaterThan(0);
    expect(smaller).toBeGreaterThan(0);
  });

  it('exchanges a dish, also an unknown one, and leaves the others', () => {
    let offered = 0;
    each((one) => {
      const { plan, ctx, lost, known, next } = one;
      const snapshot = {
        plans: [plan, next],
        recipes: known,
        ingredients,
        people: ctx.people,
        planningPeople: ctx.people,
        stock: ctx.stock,
        settings: { timeLimits: {} },
      } as unknown as Snapshot;
      const coming = plan.batches.filter((batch) => !batch.cooked);
      const tapped = [
        ...lost.filter((batch) => !batch.cooked),
        ...coming.filter((batch) => !lost.includes(batch)).slice(0, 1),
      ];
      for (const batch of tapped) {
        const meal = plan.meals.find((other) => other.batchId === batch.id)!;
        const { candidates } = swapCandidates({ snapshot, plan, mealKey: mealKey(meal), today: ctx.today });
        offered += candidates.length;
        for (const { plan: week, kcalChange } of candidates) {
          expectStrict(week, one);
          expectUntouched(
            week,
            plan,
            lost.filter((other) => other !== batch),
          );
          expect(Object.values(kcalChange).every(Number.isFinite)).toBe(true);
          const before = dishAt(plan);
          for (const [key, dish] of dishAt(week))
            if (plan.meals.find((other) => mealKey(other) === key)!.batchId !== batch.id)
              expect(dish).toBe(before.get(key));
        }
      }
    }, 6);
    expect(offered).toBeGreaterThan(0);
  });

  it('keeps a shopping list: nothing that another phone wrote goes, and what is missing is named', () => {
    each(({ plan, ctx, known, next }) => {
      const listOn = (stock: StockItem[], list: ListItem[], book: ReadonlyMap<Id, Recipe>) =>
        deriveAll(
          { plans: [plan, next], planInfo: new Map(), list },
          stock,
          book,
          ingredients,
          ctx.today,
          null,
        );
      const unknown = unknownDishes([plan, next], known, ingredients, ctx.today);
      const full = listOn(ctx.stock, [], recipes);
      expect(full).not.toHaveProperty('unknown');
      const alone = listOn(ctx.stock, [], known);
      expect(alone.unknown ?? []).toEqual(unknown);
      if (unknown.length === 0) return;
      const { put, remove } = listOn(ctx.stock, full.put, known);
      expect(remove).toEqual([]);
      const had = new Map(full.put.map((row) => [row.id, row.neededGrams!]));
      for (const row of put) expect(row.neededGrams!).toBeGreaterThanOrEqual(had.get(row.id) ?? 0);
      expect(() =>
        toFreeze(
          { plans: [plan, next], planInfo: new Map(), list: full.put },
          ctx.stock,
          known,
          ingredients,
          ctx.today,
        ),
      ).not.toThrow();
    });
  });
});
