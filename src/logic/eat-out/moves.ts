// The ways to use a dish that lost its eaters. Each one is a week with gaps; refill.ts closes them.
import type { Batch, GuestMeal, Id, Meal, WeekInput } from '../../domain/types.ts';
import { daysBetween } from '../days.ts';
import { canEatFrom, fitFor, withoutFrom } from '../fit.ts';
import { dishId, mealKey } from '../nutrition.ts';
import { potOf } from '../pot.ts';
import { isDue } from '../swaps.ts';
import type { Situation } from './situation.ts';

export type Move = 'later' | 'freeze' | 'drop' | 'smaller';

export interface Variant {
  /** Missing if no dish lost a meal, as with a new estimate for a meal out. */
  move?: Move;
  batches: Batch[];
  /** A missing `share` is still to be chosen. */
  meals: Meal[];
  /** Meals that lost their dish and need another one. */
  gaps: readonly Meal[];
  guests: GuestMeal[];
  /** A dish that has left the week and does not come back as another one's replacement. */
  gone: Id | null;
}

export function movesFor(situation: Situation, bought: boolean): Variant[] {
  const { main, input, lost } = situation;
  const { recipes } = input;
  const base = { batches: situation.batches, meals: situation.meals, guests: [...situation.guests] };
  const start = { ...base, gaps: situation.refused, gone: null };
  if (!main) {
    // An unknown dish, of which others still eat.
    const isEaten = lost.some((meal) => base.meals.some((one) => one.batchId === meal.batchId));
    const move = isEaten ? ('smaller' as const) : ('drop' as const);
    return [tidy(situation, { ...start, ...(lost.length > 0 && { move }) })];
  }

  const recipe = recipes.get(main.recipeId)!;
  const left = base.meals.filter((meal) => meal.batchId === main.id);
  const isEatenThen = left.some((meal) => meal.date === main.cookDate);

  if (situation.isSettled(main)) {
    const variants = spareLater(situation, main).map((one) => tidy(situation, one));
    // Whether there is room for it is seen when the rest of the week is known.
    if (canFreeze(situation, main)) variants.push(tidy(situation, { ...start, move: 'freeze' }));
    return [...variants, tidy(situation, { ...start, move: 'drop' })];
  }
  // Somebody still eats it on its day, so it is cooked, only less of it.
  if (isEatenThen) return [tidy(situation, { ...start, move: 'smaller' })];

  const variants: Variant[] = [];
  const moved = cookWhenEaten(situation, main, left);
  if (moved)
    variants.push(
      tidy(situation, {
        ...start,
        move: 'smaller',
        batches: base.batches.map((batch) => (batch === main ? moved : batch)),
      }),
    );
  variants.push(...dishLater(situation, main, lost).map((one) => tidy(situation, one)));
  const without = {
    ...start,
    batches: base.batches.filter((batch) => batch !== main),
    meals: base.meals.filter((meal) => meal.batchId !== main.id),
    gaps: [...situation.refused, ...left],
    gone: dishId(recipe),
  };
  if (bought) variants.push(tidy(situation, { ...without, move: 'freeze' }));
  variants.push(tidy(situation, { ...without, move: 'drop' }));
  return variants;
}

/** Whether what is left of a ready dish may go into the freezer today. */
export function canFreeze({ input }: Situation, { recipeId, cookDate }: Batch): boolean {
  const { freezable, days } = input.recipes.get(recipeId)!.leftovers;
  return freezable && daysBetween(cookDate, input.today) <= days;
}

/** A dish that nobody eats on its day is cooked on the first day it is eaten, if it is one for that meal. */
function cookWhenEaten({ input, isUnknown }: Situation, batch: Batch, own: readonly Meal[]): Batch | null {
  const [first] = [...own].sort((a, b) => a.date.localeCompare(b.date));
  if (!first) return null;
  const recipe = input.recipes.get(batch.recipeId);
  // Whether it could be cooked later nobody knows.
  if (!recipe || isUnknown(batch)) return batch;
  const isMeal = own
    .filter((meal) => meal.date === first.date)
    .every((meal) => recipe.slots.includes(meal.slot));
  return isMeal ? { ...batch, cookDate: first.date } : null;
}

/** The other dishes: whatever nobody eats any more disappears, the rest follows its first eater. */
function tidy(situation: Situation, variant: Variant): Variant {
  const batches: Batch[] = [];
  const gaps = [...variant.gaps];
  let { meals } = variant;
  for (const batch of variant.batches) {
    const own = meals.filter((meal) => meal.batchId === batch.id);
    const before = situation.plan.meals.filter((meal) => meal.batchId === batch.id);
    const isHit = own.length < before.length;
    if (situation.isSettled(batch) || !isHit || own.some((meal) => meal.date === batch.cookDate)) {
      batches.push(batch);
      continue;
    }
    const moved = cookWhenEaten(situation, batch, own);
    if (moved) batches.push(moved);
    else {
      gaps.push(...own);
      meals = meals.filter((meal) => meal.batchId !== batch.id);
    }
  }
  const ids = new Set(batches.map((batch) => batch.id));
  return {
    ...variant,
    batches,
    meals,
    gaps,
    guests: variant.guests.filter(
      (one) =>
        one.batchId === '' ||
        ids.has(one.batchId) ||
        gaps.some((gap) => gap.date === one.date && gap.slot === one.slot),
    ),
  };
}

/** The whole dish takes the place of each later one for the same meal; that one leaves the week. */
function dishLater(situation: Situation, main: Batch, lost: readonly Meal[]): Variant[] {
  const { input, isAfter } = situation;
  const { recipes } = input;
  const recipe = recipes.get(main.recipeId)!;
  const slots = new Set(lost.filter((meal) => meal.batchId === main.id).map((meal) => meal.slot));
  const variants: Variant[] = [];
  for (const other of situation.batches) {
    if (other === main || situation.isSettled(other) || situation.isChosen(other)) continue;
    const own = situation.meals.filter((meal) => meal.batchId === other.id);
    const then = own.filter((meal) => meal.date === other.cookDate);
    if (!then.some((meal) => slots.has(meal.slot) && isAfter(meal))) continue;
    if (!then.every((meal) => recipe.slots.includes(meal.slot))) continue;
    const moved = { ...main, cookDate: other.cookDate };
    const takes = own.filter(
      ({ date, slot, personId }) =>
        daysBetween(other.cookDate, date) <= recipe.leftovers.days &&
        (recipe.slots.includes(slot) ||
          (slot === 'lunch' && date > other.cookDate && recipe.slots.includes('dinner'))) &&
        canHave(moved, personId, input),
    );
    if (then.some((meal) => !takes.includes(meal))) continue;
    const old = situation.meals.filter((meal) => meal.batchId === main.id);
    variants.push({
      move: 'later',
      batches: situation.batches
        .filter((batch) => batch !== other)
        .map((batch) => (batch === main ? moved : batch)),
      meals: situation.meals
        .filter((meal) => !old.includes(meal) && (takes.includes(meal) || !own.includes(meal)))
        .map((meal) => (takes.includes(meal) ? fromPot(meal, moved, situation) : meal)),
      gaps: [...situation.refused, ...old, ...own.filter((meal) => !takes.includes(meal))],
      guests: situation.guests.map((guest) =>
        guest.batchId === other.id ? { ...guest, batchId: main.id } : guest,
      ),
      gone: null,
    });
  }
  return variants;
}

/** The spare portions of a cooked dish take the place of a later lunch or dinner of the same people. */
function spareLater(situation: Situation, main: Batch): Variant[] {
  const { input, isAfter } = situation;
  const recipe = input.recipes.get(main.recipeId)!;
  const losers = new Set(
    situation.lost.filter((meal) => meal.batchId === main.id).map((meal) => meal.personId),
  );
  const others = new Map(situation.batches.map((batch) => [batch.id, batch]));
  const byPlace = new Map<string, Meal[]>();
  for (const meal of situation.meals) {
    const { slot, date, personId, batchId = '' } = meal;
    const other = others.get(batchId);
    if (
      !losers.has(personId) ||
      !canHave(main, personId, input) ||
      !other ||
      other === main ||
      !isAfter(meal)
    )
      continue;
    if (slot !== 'lunch' && slot !== 'dinner') continue;
    if (situation.isSettled(other) || situation.isChosen(other)) continue;
    const days = daysBetween(main.cookDate, date);
    if (days > recipe.leftovers.days) continue;
    // The pot has a portion to spare, not a dinner for guests.
    if (situation.guests.some((guest) => guest.date === date && guest.slot === slot)) continue;
    if (!recipe.slots.includes(slot) && !(slot === 'lunch' && days > 0 && recipe.slots.includes('dinner')))
      continue;
    const isTwice = situation.meals.some(
      (one) => one.batchId === main.id && one.personId === personId && one.date === date,
    );
    if (isTwice) continue;
    byPlace.set(`${date}|${slot}`, [...(byPlace.get(`${date}|${slot}`) ?? []), meal]);
  }
  return [...byPlace.values()].map((places) => ({
    move: 'later',
    batches: situation.batches,
    meals: situation.meals.map((meal) => (places.includes(meal) ? fromPot(meal, main, situation) : meal)),
    gaps: situation.refused,
    guests: [...situation.guests],
    gone: null,
  }));
}

/** Whether a pot suits somebody; one that may be ready by now as it is, a later one as it will be made. */
function canHave(batch: Batch, personId: Id, { people, recipes, ingredients, today }: WeekInput): boolean {
  const person = people.find((one) => one.id === personId)!;
  const pot = potOf(recipes, batch)!;
  return isDue(batch, today) ? canEatFrom(pot, person, ingredients) : fitFor(pot, person, ingredients).fits;
}

/** The meal with another dish on the plate, its portion open, and without what this person avoids. */
function fromPot(meal: Meal, batch: Batch, { input }: Situation): Meal {
  const { personId, date, slot } = meal;
  const person = input.people.find((one) => one.id === personId)!;
  const pot = potOf(input.recipes, batch)!;
  const without = withoutFrom(pot, person, input.ingredients, false);
  return { personId, date, slot, kind: 'batch', batchId: batch.id, ...(without.length > 0 && { without }) };
}

export const keysOf = (meals: readonly Meal[]): ReadonlySet<string> => new Set(meals.map(mealKey));
