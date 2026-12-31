// Meals out of the house: what becomes of the dish, of the food that is at home, and of the calories.
// The parts are in eat-out/: what is given (situation), what can be done (moves), the new week (refill).
import { addDays } from '../domain/dates.ts';
import type { DateStr, Id, Problem, Slot, WeekInput, WeekPlan } from '../domain/types.ts';
import { movesFor, portionGrams, type Move } from './eat-out/moves.ts';
import { check, countErrors, refill, type Refilled } from './eat-out/refill.ts';
import { look, type MealOut, type Situation } from './eat-out/situation.ts';
import { freezerSpace, isFrozenGoods } from './place.ts';
import { createPortioner } from './portions.ts';
import { allocate, type Allocation } from './stock.ts';
import { checkOptions, checkPeople } from './validate.ts';
import { withTastes } from './week/tastes.ts';

/** `freezerGrams` is what is left of this week's limit. */
export type EatOutContext = WeekInput & { bought: boolean };
export interface EatOutOption {
  plan: WeekPlan;
  move: Move;
  problems: Problem[];
  freeze?: { stockId: Id; grams: number }[];
  /** Food at home that was meant for this week and that no meal needs now, apart from `freeze`. */
  unused?: { stockId: Id; grams: number; useBy: DateStr | null }[];
}

/** Best first: grams that go to waste or are bought again, with these additions. */
const COST = { changedDish: 40, weekMissed: 60 } as const;
const TIES: readonly Move[] = ['smaller', 'later', 'freeze', 'drop'];
/** Nobody misses less. */
const LEAST_GRAMS = 1;
/** Food for the first days of the next week is no waste. */
const DAYS_TO_USE = 8;

interface Rated extends Refilled {
  errors: number;
  cost: number;
  freeze: { stockId: Id; grams: number }[];
  unused: NonNullable<EatOutOption['unused']>;
}

/** Repairs a week after meals were moved out of the house; best option first, always at least one. */
export function eatOut(
  plan: WeekPlan,
  who: Id[],
  date: DateStr,
  slots: Slot[],
  as: 'eatenOut' | 'skipped',
  kcalAssumed: Record<string, number>,
  ctx: EatOutContext,
): { options: EatOutOption[] } {
  const { id, weekStart, shoppingDay } = plan;
  const out: MealOut = { who, date, slots, as, kcalAssumed };
  // The plan as it is, with today's tastes; `keep` goes on telling what is cooked and chosen.
  const { batches, meals } = plan;
  const cooked = new Set(ctx.keep.batches.filter((batch) => batch.cooked).map((batch) => batch.id));
  const marked = batches.map((batch) => (cooked.has(batch.id) ? { ...batch, cooked: true } : batch));
  const now = withTastes({ ...ctx, id, weekStart, shoppingDay, keep: { batches: marked, meals } });
  const input = { ...now, keep: ctx.keep };
  const situation = look({ ...plan, meals: now.keep.meals }, out, input);

  const isUsable = [...checkPeople(input.people), ...checkOptions(input)].every(
    (problem) => problem.code !== 'badInput',
  );
  if (!isUsable || situation.meals.every((meal, at) => meal === situation.plan.meals[at])) {
    const same = { ...plan, meals: situation.meals, guests: [...situation.guests] };
    return { options: [{ plan: same, move: 'drop', problems: check(situation, same) }] };
  }

  const portioner = createPortioner(input.people, input.recipes, input.ingredients);
  const before = allocationOf(plan);
  const byMove = new Map<Move, Rated>();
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
    ({ variant, freeze }) =>
      // Freezing raw food is only a choice if there is some, and it fits.
      variant.move !== 'freeze' || freeze.length > 0 || isCookedAlready(situation),
  );
  const least = Math.min(...all.map(({ problems }) => brokenRules(problems)));
  const options = all
    .filter(({ problems }) => brokenRules(problems) === least)
    .sort(
      (a, b) =>
        a.errors - b.errors || a.cost - b.cost || TIES.indexOf(a.variant.move) - TIES.indexOf(b.variant.move),
    )
    .map(({ variant, plan: next, problems, freeze, unused }): EatOutOption => ({
      plan: next,
      move: variant.move,
      problems,
      ...(freeze.length > 0 && { freeze }),
      ...(unused.length > 0 && { unused }),
    }));
  return { options };

  function allocationOf(week: WeekPlan): Allocation {
    const { stock, recipes, ingredients, today, open, freezerGrams } = input;
    return allocate(week, stock, recipes, ingredients, today, { open, freezerGrams });
  }

  function rate(done: Refilled): Rated {
    const after = allocationOf(done.plan);
    const wasFree = new Map(before.free.map((item) => [item.id, item.grams]));
    const freed = after.free
      .map((item) => ({ ...item, grams: item.grams - (wasFree.get(item.id) ?? 0) }))
      .filter((item) => item.grams >= LEAST_GRAMS);
    const freeze = done.variant.move === 'freeze' ? toFreeze(after, freed) : [];
    const frozen = new Map(freeze.map((one) => [one.stockId, one.grams]));
    const unused = freed
      .map(({ id: stockId, grams, useBy }) => ({ stockId, grams: grams - (frozen.get(stockId) ?? 0), useBy }))
      .filter((one) => one.grams >= LEAST_GRAMS);

    const end = addDays(weekStart, DAYS_TO_USE);
    let cost = 0;
    for (const { grams, useBy } of unused) if (useBy !== null && useBy < end) cost += grams;
    if (ctx.bought) {
      const had = new Map(before.needs.map((need) => [need.ingredientId, need.refill ? 0 : need.grams]));
      for (const { ingredientId, grams, refill: isRefill } of after.needs)
        if (!isRefill) cost += Math.max(0, grams - (had.get(ingredientId) ?? 0));
    }
    const { main } = situation;
    if (main && isCookedAlready(situation) && done.variant.move === 'drop')
      cost += portionGrams(situation, main);
    const dishes = new Set(plan.batches.map((batch) => batch.recipeId));
    cost += COST.changedDish * done.plan.batches.filter((batch) => !dishes.has(batch.recipeId)).length;
    cost += COST.weekMissed * missesWeek(done.problems);
    return { ...done, errors: countErrors(done.problems), cost, freeze, unused };
  }

  /** Short-lived food of the dish that left the week, all of it or nothing. */
  function toFreeze(
    after: Allocation,
    freed: readonly { id: Id; ingredientId: Id; grams: number; useBy: DateStr | null }[],
  ): { stockId: Id; grams: number }[] {
    const { stock, ingredients, freezerGrams } = input;
    const itemById = new Map(stock.map((item) => [item.id, item]));
    const end = addDays(weekStart, DAYS_TO_USE);
    let room = freezerGrams;
    for (const { ingredientId, grams, freeze } of after.uses)
      if (freeze) room -= freezerSpace(ingredients.get(ingredientId)!, grams);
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

const isCookedAlready = ({ main, isSettled }: Situation): boolean => main !== null && isSettled(main);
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
