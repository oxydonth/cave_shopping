// What a meal out changes, and what can no longer be changed because it has been eaten or cooked.
import type { Batch, DateStr, GuestMeal, Id, Meal, Slot, WeekInput, WeekPlan } from '../../domain/types.ts';
import { isKnown, isUsual } from '../fixed.ts';
import { SLOTS } from '../limits.ts';
import { guestShare, isAmount, mealKey, nutrition } from '../nutrition.ts';
import { potOf } from '../pot.ts';

/** `SLOTS` has the order of a day. */
const orderOf = (slot: Slot): number => SLOTS.indexOf(slot);

export interface MealOut {
  who: readonly Id[];
  date: DateStr;
  slots: readonly Slot[];
  as: 'eatenOut' | 'skipped';
  kcalAssumed: Readonly<Record<string, number>>;
}
export type Situation = ReturnType<typeof look>;

/**
 * `input.keep` tells what has been cooked and which dishes the household has chosen; `excluded` are
 * meals of the plan that must not be served any more.
 */
export function look(plan: WeekPlan, out: MealOut, input: WeekInput, excluded: readonly Meal[] = []) {
  const { people, recipes, ingredients, today, keep } = input;
  const { date, as, kcalAssumed } = out;
  const personById = new Map(people.map((person) => [person.id, person]));
  const mealByKey = new Map(plan.meals.map((meal) => [mealKey(meal), meal]));

  // ---------------------------------------------------------------- the meals out
  const outside = new Map<string, Meal>();
  for (const personId of out.who)
    for (const slot of out.slots) {
      const at = { personId, date, slot };
      const key = mealKey(at);
      const kcal = kcalAssumed[key];
      const person = personById.get(personId);
      if (!person || date < plan.weekStart) continue;
      if (!mealByKey.has(key) && !(person.slotShares[slot] > 0) && kcal === undefined) continue;
      const isGiven = as === 'eatenOut' && kcal !== undefined && isAmount(kcal);
      outside.set(key, { ...at, kind: as, ...(isGiven && { kcalAssumed: kcal }) });
    }
  const lost = plan.meals.filter((meal) => meal.kind === 'batch' && outside.has(mealKey(meal)));
  const refusedKeys = new Set(excluded.map(mealKey).filter((key) => !outside.has(key)));
  const refused = plan.meals.filter((meal) => refusedKeys.has(mealKey(meal)));
  const meals = plan.meals.flatMap((meal) =>
    refusedKeys.has(mealKey(meal)) ? [] : [outside.get(mealKey(meal)) ?? meal],
  );
  for (const [key, meal] of outside) if (!mealByKey.has(key)) meals.push(meal);
  /** Guests come to a dish of the household; if nobody eats it at home, they are not there either. */
  const guests = plan.guests.filter(
    (guest) =>
      !lost.some((meal) => meal.date === guest.date && meal.slot === guest.slot) ||
      meals.some(
        (meal) => meal.batchId === guest.batchId && meal.date === guest.date && meal.slot === guest.slot,
      ),
  );

  // ---------------------------------------------------------------- what stays as it is
  const firstOut = Math.min(...out.slots.map((slot) => orderOf(slot)));
  /** Over: earlier days, and today's meals before the first one that changes. */
  const isOver = (meal: { date: DateStr; slot: Slot }): boolean =>
    meal.date < today || (meal.date === today && (date !== today || orderOf(meal.slot) < firstOut));
  const cooked = new Set(keep.batches.filter((batch) => batch.cooked).map((batch) => batch.id));
  const batches = plan.batches.map((batch): Batch =>
    cooked.has(batch.id) ? { ...batch, cooked: true } : { ...batch },
  );
  /** The amount can no longer change. */
  const settled = new Set(
    batches
      .filter(
        (batch) =>
          batch.cooked ||
          batch.cookDate < today ||
          meals.some((meal) => meal.batchId === batch.id && isOver(meal)),
      )
      .map((batch) => batch.id),
  );
  const pinned = new Set(keep.batches.map((batch) => batch.id));
  const usual = new Set(
    batches
      .filter((batch) => {
        const recipe = recipes.get(batch.recipeId);
        const own = plan.meals.filter((meal) => meal.batchId === batch.id);
        return (
          !!recipe &&
          own.length > 0 &&
          own.every((meal) => isUsual(meal, recipe, personById.get(meal.personId)))
        );
      })
      .map((batch) => batch.id),
  );

  const unknown = new Set(
    batches.filter((batch) => !isKnown({ recipes, ingredients }, batch)).map((batch) => batch.id),
  );
  /** Of an unknown dish that somebody no longer eats less is cooked, and the others get as much as before. */
  for (const batch of batches) {
    if (!unknown.has(batch.id) || settled.has(batch.id) || !(batch.scale > 0)) continue;
    if (!lost.some((meal) => meal.batchId === batch.id)) continue;
    const eating = meals.filter((meal) => meal.batchId === batch.id);
    let left = 0;
    for (const meal of eating) left += meal.share ?? 0;
    for (const guest of guests) if (guest.batchId === batch.id) left += guestShare(guest, batch.scale);
    if (!(left > 0)) continue;
    batch.scale *= left;
    for (const meal of eating)
      if (meal.share !== undefined) meals[meals.indexOf(meal)] = { ...meal, share: meal.share / left };
  }

  /** The dish that lost most calories; its best use is looked for. */
  let main: Batch | null = null;
  let most = 0;
  for (const batch of batches) {
    if (!isKnown({ recipes, ingredients }, batch)) continue;
    const share = lost.reduce((sum, meal) => sum + (meal.batchId === batch.id ? (meal.share ?? 0) : 0), 0);
    if (share === 0) continue;
    const { kcal } = nutrition(potOf(recipes, batch)!, batch.scale, ingredients);
    if (main && kcal * share <= most) continue;
    main = batch;
    most = kcal * share;
  }

  return {
    plan,
    input,
    out,
    /** The week with the meals out, and all dishes as they were. */
    batches,
    meals,
    guests: guests as readonly GuestMeal[],
    lost,
    /** They need another dish, whatever becomes of the meals out. */
    refused,
    main,
    isOver,
    isSettled: (batch: Batch) => settled.has(batch.id),
    /** Chosen by the household, eaten every day, or unknown here: takes no other dish's place and gives up none. */
    isChosen: (batch: Batch) => pinned.has(batch.id) || usual.has(batch.id) || unknown.has(batch.id),
    isUsual: (batch: Batch) => usual.has(batch.id),
    /** Nobody here can calculate it: dish and portions stay as they are. */
    isUnknown: (batch: Batch) => unknown.has(batch.id),
    /** Whether a meal comes after the ones that change. */
    isAfter: (meal: { date: DateStr; slot: Slot }) =>
      !isOver(meal) &&
      (meal.date > date || (meal.date === date && orderOf(meal.slot) > firstOut)) &&
      // Of a day that is over nobody knows how far today has come.
      (date >= today || meal.date > today),
  };
}
