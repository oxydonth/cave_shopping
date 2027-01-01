// The record of one cooking of a pot: all that belongs to it (WP-6.md, "Pots marked as cooked").
// It is written once, on the cooking's own rows, and the pot is shown from it.
import type { Batch, DateStr, GuestMeal, Id, Meal, Swaps, WeekPlan } from '../domain/types.ts';
import { CLEARLY_LESS, SERVINGS_AT_SCALE_1, SHARE_TOLERANCE } from '../logic/limits.ts';
import { guestShare, mealKey } from '../logic/nutrition.ts';

export interface Cooking {
  recipe: Id;
  /** The day of the pot in the plan. */
  date: DateStr;
  scale: number;
  swaps: Swaps | null;
  swapsFor: string | null;
  /** Foods of which the ordinary product was taken for the pot. */
  ordinary: Id[] | null;
  /** Share of the pot by `mealKey`. */
  meals: Record<string, number>;
  /** What a meal of `meals` left off its plate, where it left off something. */
  without: Record<string, Id[]>;
  /** Number of guests by `date|slot`. */
  guests: Record<string, number>;
}

const sittingOf = ({ date, slot }: Pick<GuestMeal, 'date' | 'slot'>) => `${date}|${slot}`;
const sum = (values: number[]) => values.reduce((all, one) => all + one, 0);
/** By how much each must shrink so that together they are not more than `left`; 0 where nothing is. */
const fit = (asked: number, left: number) =>
  asked <= left + SHARE_TOLERANCE ? 1 : left > SHARE_TOLERANCE ? left / asked : 0;

const eatersOf = (plan: WeekPlan, batchId: Id) => ({
  meals: plan.meals.filter((m) => m.kind === 'batch' && m.batchId === batchId),
  guests: plan.guests.filter((g) => g.batchId === batchId),
});

/** The pot as the plan shows it, handing out no more than it holds: guests first. */
export function cookingOf(plan: WeekPlan, batchId: Id): Cooking | null {
  const batch = plan.batches.find((b) => b.id === batchId);
  if (!batch || !(batch.scale > 0)) return null;
  const { meals, guests } = eatersOf(plan, batchId);
  const forGuests = sum(guests.map((g) => guestShare(g, batch.scale)));
  const ofGuests = fit(forGuests, 1);
  const ofUs = fit(sum(meals.map((m) => m.share ?? 0)), Math.max(0, 1 - forGuests));
  return {
    recipe: batch.recipeId,
    date: batch.cookDate,
    scale: batch.scale,
    swaps: batch.swaps ?? null,
    swapsFor: batch.swapsFor ?? null,
    ordinary: batch.ordinary ?? null,
    meals: Object.fromEntries(meals.map((m) => [mealKey(m), (m.share ?? 0) * ofUs])),
    without: Object.fromEntries(meals.flatMap((m) => (m.without?.length ? [[mealKey(m), m.without]] : []))),
    guests: Object.fromEntries(guests.map((g) => [sittingOf(g), g.servings * ofGuests])),
  };
}

/** A meal whose pot somebody said was not cooked. */
export function asSkipped(meal: Meal): Meal {
  const skipped: Meal = { ...meal, kind: 'skipped' };
  delete skipped.batchId;
  delete skipped.share;
  delete skipped.without;
  return skipped;
}

/**
 * The plan with this pot as it was cooked. The meal row says who eats, the record how much. Who the
 * record does not know gets what is left, at most what the row asks.
 */
export function withCooking(plan: WeekPlan, batchId: Id, cooking: Cooking): WeekPlan {
  const { meals, guests } = eatersOf(plan, batchId);
  const holds = cooking.scale * SERVINGS_AT_SCALE_1; // in servings
  const known = (meal: Meal) => mealKey(meal) in cooking.meals;
  // Guests who are fewer than at the cooking take only what is still theirs.
  const recorded = (g: GuestMeal) => {
    const then = cooking.guests[sittingOf(g)];
    return then === undefined ? undefined : Math.min(then, g.servings);
  };
  const taken =
    sum(meals.map((m) => cooking.meals[mealKey(m)] ?? 0)) + sum(guests.map((g) => recorded(g) ?? 0)) / holds;
  const asked =
    sum(meals.map((m) => (known(m) ? 0 : (m.share ?? 0)))) +
    sum(guests.map((g) => (sittingOf(g) in cooking.guests ? 0 : g.servings))) / holds;
  const ofNew = fit(asked, Math.max(0, 1 - taken));
  const mealShare = (meal: Meal) => (known(meal) ? cooking.meals[mealKey(meal)]! : (meal.share ?? 0) * ofNew);
  const guestServings = (g: GuestMeal) => recorded(g) ?? g.servings * ofNew;
  // What the rows ask is what was planned; both counted in servings, each of its own size of pot.
  const row = plan.batches.find((b) => b.id === batchId)!;
  const rowHolds = row.scale * SERVINGS_AT_SCALE_1;
  // Servings of another dish, planned without knowing of the cooking, say nothing about this one:
  // whom it was cooked for has what was planned for them.
  const planned = (meal: Meal) =>
    row.recipeId !== cooking.recipe && known(meal) ? mealShare(meal) * holds : (meal.share ?? 0) * rowHolds;
  const eaters = [
    ...meals.map((m) => [mealKey(m), planned(m), mealShare(m) * holds] as const),
    ...guests.map((g) => [sittingOf(g), g.servings, guestServings(g)] as const),
  ];
  // What nobody takes, such as the part of somebody who eats out after all, can make up for it.
  const spare = Math.max(0, holds - sum(eaters.map(([, , given]) => given)));
  const missing = sum(eaters.map(([, planned, given]) => Math.max(0, planned - given)));
  const filled = missing > 0 ? Math.min(1, spare / missing) : 0;
  const short = eaters.flatMap(([key, planned, given]) =>
    given + Math.max(0, planned - given) * filled < planned * CLEARLY_LESS ? [key] : [],
  );
  const invited = Object.fromEntries(
    guests.flatMap((g) =>
      g.servings - guestServings(g) > SHARE_TOLERANCE ? [[sittingOf(g), g.servings]] : [],
    ),
  );
  return {
    ...plan,
    batches: plan.batches.map((batch) => {
      if (batch.id !== batchId) return batch;
      const { recipe: recipeId, date: cookDate, scale, swaps, swapsFor, ordinary } = cooking;
      const marked = Object.keys(cooking.meals);
      const cooked: Batch = { ...batch, recipeId, cookDate, scale, cooked: true, marked };
      delete cooked.swaps;
      delete cooked.swapsFor;
      delete cooked.ordinary;
      delete cooked.short;
      delete cooked.invited;
      if (short.length > 0) cooked.short = short;
      if (Object.keys(invited).length > 0) cooked.invited = invited;
      const products = { ...(swaps && { swaps }), ...(swapsFor && { swapsFor }) };
      return { ...cooked, ...products, ...(ordinary && { ordinary }) };
    }),
    meals: plan.meals.map((meal) => {
      if (meal.kind !== 'batch' || meal.batchId !== batchId) return meal;
      if (!known(meal)) return { ...meal, share: mealShare(meal) };
      const then: Meal = { ...meal, share: mealShare(meal) };
      delete then.without;
      const without = cooking.without[mealKey(meal)];
      return without ? { ...then, without } : then;
    }),
    guests: plan.guests.map((guest) =>
      guest.batchId === batchId ? { ...guest, servings: guestServings(guest) } : guest,
    ),
  };
}
