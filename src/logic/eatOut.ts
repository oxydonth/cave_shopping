// Meals out of the house: what becomes of the dish, of the food that is at home, and of the calories.
// The parts are in eat-out/: what is given (situation), what can be done (moves), the new week (refill).
import { addDays } from '../domain/dates.ts';
import type { DateStr, Id, Problem, Slot, WeekInput, WeekPlan } from '../domain/types.ts';
import { canFreeze, movesFor, type Move } from './eat-out/moves.ts';
import { check, countErrors, refill, type Refilled } from './eat-out/refill.ts';
import { look, type MealOut } from './eat-out/situation.ts';
import { isKnown } from './fixed.ts';
import { batchItems, guestShare, mealKey, rowIsLeftOut } from './nutrition.ts';
import { freezerSpace, isFrozenGoods } from './place.ts';
import { createPortioner } from './portions.ts';
import { allocate, type Allocation } from './stock.ts';
import { isDue, withSwaps } from './swaps.ts';
import { checkOptions, checkPeople } from './validate.ts';
import { withTastes } from './week/tastes.ts';

/** `freezerGrams` is what is left of this week's limit. */
export type EatOutContext = WeekInput & { bought: boolean };
export interface EatOutOption {
  plan: WeekPlan;
  /** Missing if no dish lost a meal: only the estimate of a meal out is new. */
  move?: Move;
  problems: Problem[];
  freeze?: { stockId: Id; grams: number }[];
  /** Food at home that was meant for this week and that no meal needs now, apart from `freeze`. */
  unused?: { stockId: Id; grams: number; useBy: DateStr | null }[];
  /**
   * Portions of cooked dishes that no meal needs now, as weight on the plate. With `freeze` they fit into the
   * freezer and should go there, the others are eaten by `useBy` or thrown away.
   */
  portions?: { batchId: Id; grams: number; useBy: DateStr; freeze?: true }[];
}

/** Best first: grams that go to waste or are bought again, with these additions; four meals weigh 120 g. */
const COST = { changedMeal: 30, weekMissed: 60 } as const;
const TIES: readonly Move[] = ['smaller', 'later', 'freeze', 'drop'];
const orderOf = (move: Move | undefined): number => (move ? TIES.indexOf(move) : -1);
/** Nobody misses less. */
const LEAST_GRAMS = 1;
/** Food for the first days of the next week is no waste. */
const DAYS_TO_USE = 8;

interface Rated extends Refilled {
  errors: number;
  cost: number;
  freeze: { stockId: Id; grams: number }[];
  unused: NonNullable<EatOutOption['unused']>;
  portions: NonNullable<EatOutOption['portions']>;
}

/** Repairs a week after meals were moved out of the house; best option first, always at least one. */
export function eatOut(
  given: WeekPlan,
  who: Id[],
  date: DateStr,
  slots: Slot[],
  as: 'eatenOut' | 'skipped',
  kcalAssumed: Record<string, number>,
  ctx: EatOutContext,
): { options: EatOutOption[] } {
  const cooked = new Set(ctx.keep.batches.filter((batch) => batch.cooked).map((batch) => batch.id));
  const plan = withSwaps(
    given,
    ctx.people,
    ctx.recipes,
    ctx.ingredients,
    (batch) => cooked.has(batch.id) || isDue(batch, ctx.today),
  );
  const { id, weekStart, shoppingDay } = plan;
  const out: MealOut = { who, date, slots, as, kcalAssumed };
  // The plan as it is, with today's tastes; `keep` goes on telling what is cooked and chosen.
  const { batches, meals } = plan;
  const marked = batches.map((batch) => (cooked.has(batch.id) ? { ...batch, cooked: true } : batch));
  const whole = { ...ctx, id, weekStart, shoppingDay, keep: { batches: marked, meals } };
  const { input: now, refused } = withTastes(whole);
  const input = { ...now, keep: ctx.keep };
  const wanted = new Map(now.keep.meals.map((meal) => [mealKey(meal), meal]));
  const served = meals.map((meal) => wanted.get(mealKey(meal)) ?? meal);
  const situation = look({ ...plan, meals: served }, out, input, refused);

  const isUsable = [...checkPeople(input.people), ...checkOptions(input)].every(
    (problem) => problem.code !== 'badInput',
  );
  const isSame = situation.refused.length === 0 && situation.meals.every((meal, at) => meal === served[at]);
  if (!isUsable || isSame) {
    const same = { ...plan, meals: situation.meals, guests: [...situation.guests] };
    return { options: [{ plan: same, problems: check(situation, same) }] };
  }

  const portioner = createPortioner(input.people, input.recipes, input.ingredients);
  const before = allocationOf(plan);
  const byMove = new Map<Move | undefined, Rated>();
  for (const variant of movesFor(situation, ctx.bought)) {
    const rated = rate(refill(situation, variant, portioner, ctx.bought, 'near'));
    const other = byMove.get(variant.move);
    if (!other || isBetter(rated, other)) byMove.set(variant.move, rated);
  }
  for (const [move, rated] of byMove) {
    let best = rated;
    for (const reach of ['far', 'dishes'] as const) {
      const isMissed = reach === 'far' && missesWeek(best.problems) > 0;
      if (best.errors === 0 && !isMissed) break;
      const wider = rate(refill(situation, rated.variant, portioner, ctx.bought, reach));
      if (isBetter(wider, best)) best = wider;
    }
    byMove.set(move, best);
  }

  const all = [...byMove.values()].filter(
    ({ variant, freeze, portions }) =>
      // Freezing is only a choice if there is something to freeze, and it fits.
      variant.move !== 'freeze' ||
      freeze.length > 0 ||
      portions.some((one) => one.freeze && one.batchId === situation.main?.id),
  );
  const least = Math.min(...all.map(({ problems }) => brokenRules(problems)));
  const options = all
    .filter(({ problems }) => brokenRules(problems) === least)
    .sort(
      (a, b) => a.errors - b.errors || a.cost - b.cost || orderOf(a.variant.move) - orderOf(b.variant.move),
    )
    .map(({ variant, plan: next, problems, freeze, unused, portions }): EatOutOption => ({
      plan: next,
      ...(variant.move && { move: variant.move }),
      problems,
      ...(freeze.length > 0 && { freeze }),
      ...(unused.length > 0 && { unused }),
      ...(portions.length > 0 && { portions }),
    }));
  return { options };

  function allocationOf(week: WeekPlan): Allocation {
    const { stock, recipes, ingredients, today, open, freezerGrams } = input;
    return allocate(week, stock, recipes, ingredients, today, { open, freezerGrams });
  }

  function rate(done: Refilled): Rated {
    const after = allocationOf(done.plan);
    const freed = freedFood(after);
    // Cooked dishes first: they cannot be bought again.
    let room = ctx.freezerGrams;
    for (const { ingredientId, grams, freeze } of after.uses)
      if (freeze) room -= freezerSpace(input.ingredients.get(ingredientId)!, grams);
    const portions = sparePortions(done).map((one) => {
      const batch = situation.batches.find(({ id: batchId }) => batchId === one.batchId)!;
      // The options differ in what becomes of the main dish.
      const isWanted = batch !== situation.main || done.variant.move !== 'drop';
      if (!isWanted || !canFreeze(situation, batch) || one.grams > room) return one;
      room -= one.grams;
      return { ...one, freeze: true as const };
    });
    const freeze = done.variant.move === 'freeze' ? toFreeze(freed, room) : [];
    const frozen = new Map(freeze.map((one) => [one.stockId, one.grams]));
    const unused = freed
      .map(({ id: stockId, grams, useBy }) => ({ stockId, grams: grams - (frozen.get(stockId) ?? 0), useBy }))
      .filter((one) => one.grams >= LEAST_GRAMS);

    const end = addDays(weekStart, DAYS_TO_USE);
    let cost = 0;
    for (const { grams, useBy } of unused) if (useBy !== null && useBy < end) cost += grams;
    for (const one of portions) if (!one.freeze) cost += one.grams;
    if (ctx.bought) {
      const had = new Map(before.needs.map((need) => [need.ingredientId, need.refill ? 0 : need.grams]));
      for (const { ingredientId, grams, refill: isRefill } of after.needs)
        if (!isRefill) cost += Math.max(0, grams - (had.get(ingredientId) ?? 0));
    }
    cost += COST.changedMeal * changedMeals(done.plan);
    cost += COST.weekMissed * missesWeek(done.problems);
    return { ...done, errors: countErrors(done.problems), cost, freeze, unused, portions };
  }

  /** Meals at home that get another dish than planned. */
  function changedMeals(next: WeekPlan): number {
    const dishesOf = (week: WeekPlan) => {
      const recipeOf = new Map(week.batches.map((batch) => [batch.id, batch.recipeId]));
      return new Map(week.meals.map((meal) => [mealKey(meal), recipeOf.get(meal.batchId ?? '')]));
    };
    const now = dishesOf(next);
    const isLost = new Set(situation.lost.map(mealKey));
    return [...dishesOf(plan)].filter(([key, dish]) => !isLost.has(key) && now.get(key) !== dish).length;
  }

  /** Food of which more is free than before, by lot. The same food in another pack is not unused. */
  function freedFood(after: Allocation): Freed[] {
    const wasFree = new Map(before.free.map((item) => [item.id, item.grams]));
    const change = new Map<Id, number>();
    for (const [free, sign] of [
      [after.free, 1],
      [before.free, -1],
    ] as const)
      for (const { ingredientId, grams } of free)
        change.set(ingredientId, (change.get(ingredientId) ?? 0) + sign * grams);
    const freed: Freed[] = [];
    // What ends first is named first.
    const lots = [...after.free].sort((a, b) => (a.useBy ?? '9').localeCompare(b.useBy ?? '9'));
    for (const { id: lot, ingredientId, grams, useBy } of lots) {
      const left = change.get(ingredientId)!;
      const more = Math.min(left, grams - (wasFree.get(lot) ?? 0));
      if (more < LEAST_GRAMS) continue;
      change.set(ingredientId, left - more);
      freed.push({ id: lot, ingredientId, grams: more, useBy });
    }
    return freed;
  }

  /** What the household or its guests no longer eat of dishes that are ready. */
  function sparePortions({ plan: next }: Refilled): NonNullable<EatOutOption['portions']> {
    const { recipes, ingredients } = input;
    return situation.batches.flatMap((batch) => {
      if (!situation.isSettled(batch) || !isKnown({ recipes, ingredients }, batch)) return [];
      const items = batchItems(recipes.get(batch.recipeId)!, batch.scale, ingredients, batch.swaps);
      // Food added on the plate has left the stock too.
      const weightFor = (without?: readonly Id[]) =>
        items.reduce((sum, item) => {
          const { cookedFactor = 1 } = ingredients.get(item.ingredientId)!;
          return rowIsLeftOut(items, item, without) ? sum : sum + item.grams * cookedFactor;
        }, 0);
      const eatenOf = (week: WeekPlan) => {
        let grams = 0;
        for (const { batchId, share = 0, without } of week.meals)
          if (batchId === batch.id) grams += share * weightFor(without);
        for (const guest of week.guests)
          if (guest.batchId === batch.id) grams += guestShare(guest, batch.scale) * weightFor();
        return grams;
      };
      const grams = eatenOf(situation.plan) - eatenOf(next);
      if (grams < LEAST_GRAMS) return [];
      const useBy = addDays(batch.cookDate, recipes.get(batch.recipeId)!.leftovers.days);
      return [{ batchId: batch.id, grams, useBy }];
    });
  }

  /** Short-lived food of the dish that left the week, all of it or nothing. */
  function toFreeze(freed: readonly Freed[], space: number): { stockId: Id; grams: number }[] {
    const { stock, ingredients } = input;
    const itemById = new Map(stock.map((item) => [item.id, item]));
    const end = addDays(weekStart, DAYS_TO_USE);
    let room = space;
    const rows: { stockId: Id; grams: number }[] = [];
    for (const use of before.uses) {
      const item = itemById.get(use.stockId)!;
      const food = ingredients.get(use.ingredientId)!;
      if (use.batchId !== situation.main?.id || item.place === 'freezer' || item.thawed) continue;
      if (food.keepsDays.frozen === undefined || isFrozenGoods(food)) continue;
      if (item.useBy === null || item.useBy >= end || item.useBy < input.today) continue;
      const grams = Math.min(use.grams, freed.find((one) => one.id === item.id)?.grams ?? 0);
      if (grams < LEAST_GRAMS) continue;
      room -= freezerSpace(food, grams);
      rows.push({ stockId: item.id, grams });
    }
    return room >= 0 ? rows : [];
  }
}

interface Freed {
  id: Id;
  ingredientId: Id;
  grams: number;
  useBy: DateStr | null;
}
const isBetter = (a: Rated, b: Rated): boolean =>
  a.errors < b.errors || (a.errors === b.errors && a.cost < b.cost);
const missesWeek = (problems: readonly Problem[]): number =>
  problems.filter(({ code }) => code === 'weekOver' || code === 'weekUnder').length;

/** A way that leads to spoiled food or too full a freezer is no way, if there is another one. */
const RULES: ReadonlySet<string> = new Set([
  'notFresh',
  'freezerFull',
  'repeated',
  'tooOld',
  'beforeCooking',
  'sharesWrong',
]);
const brokenRules = (problems: readonly Problem[]): number =>
  problems.filter(({ code, severity }) => severity === 'error' && RULES.has(code)).length;
