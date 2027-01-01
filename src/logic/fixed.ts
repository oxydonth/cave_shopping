// What a change must leave alone. The solver, the validator and the repairs ask here.
import type {
  Batch,
  DateStr,
  Id,
  Ingredient,
  Keep,
  Meal,
  Person,
  Recipe,
  WeekPlan,
} from '../domain/types.ts';
import { dishId, mealKey } from './nutrition.ts';
import { potOf } from './pot.ts';

export interface Fixed {
  /** Before the day of the change: eaten already. */
  past(date: DateStr): boolean;
  /** Known to be eaten: before that day, or on it if named as eaten. A cooked dish may still be waiting. */
  eaten(meal: Meal): boolean;
  /** The dish is ready, so nothing can be left out of the pot. */
  ready(batch: Batch): boolean;
  /** The amount stays. */
  batch(batch: Batch): boolean;
  /** Dish and day stay, the amount may still be free. */
  dish(batch: Batch): boolean;
  /** The portion stays. */
  meal(meal: Meal): boolean;
  /** Neither the portion nor `without` is touched, or only the portion is chosen. */
  kept(meal: Meal): boolean;
}

/** `keep` wins over the plan: see `Keep` in the contracts. */
export function fixedParts(
  keep: Keep | undefined,
  from: DateStr | undefined,
  eaten: readonly string[] = [],
): Fixed {
  const batches = new Map((keep?.batches ?? []).map((batch) => [batch.id, batch]));
  const meals = new Map((keep?.meals ?? []).map((meal) => [mealKey(meal), meal]));
  // A share is a part of a certain amount, so whoever fixes it fixes the amount too.
  const shared = new Set(
    (keep?.meals ?? []).flatMap((meal) => (meal.share !== undefined ? [meal.batchId] : [])),
  );
  const isPast = (date: DateStr) => from !== undefined && date < from;
  const batch = ({ id, cooked, cookDate }: Batch) =>
    !!cooked || isPast(cookDate) || (batches.get(id)?.scale ?? 0) > 0 || shared.has(id);
  return {
    past: isPast,
    eaten: (meal) => isPast(meal.date) || (meal.date === from && eaten.includes(mealKey(meal))),
    ready: ({ cooked, cookDate }) => !!cooked || isPast(cookDate),
    batch,
    dish: (one) => batch(one) || batches.has(one.id),
    meal: (one) => {
      const kept = meals.size > 0 ? meals.get(mealKey(one)) : undefined;
      return isPast(one.date) || (kept !== undefined && (kept.kind !== 'batch' || kept.share !== undefined));
    },
    kept: (one) => isPast(one.date) || (meals.size > 0 && meals.has(mealKey(one))),
  };
}

/** The plan with the amounts that `keep` fixes. Copies, so the input stays as it is. */
export function withKept(plan: WeekPlan, keep: Keep | undefined): WeekPlan {
  if (!keep)
    return {
      ...plan,
      batches: plan.batches.map((batch) => ({ ...batch })),
      meals: plan.meals.map((meal) => ({ ...meal })),
      guests: plan.guests.map((guest) => ({ ...guest })),
    };
  const batches = new Map(keep.batches.map((batch) => [batch.id, batch]));
  const meals = new Map(keep.meals.map((meal) => [mealKey(meal), meal]));
  return {
    ...plan,
    batches: plan.batches.map((batch) => {
      const kept = batches.get(batch.id);
      return kept && kept.scale > 0 ? { ...batch, scale: kept.scale } : { ...batch };
    }),
    meals: plan.meals.map((meal) => {
      const kept = meals.get(mealKey(meal));
      if (!kept || kept.kind !== 'batch' || kept.batchId !== meal.batchId) return { ...meal };
      return {
        ...meal,
        ...(kept.share !== undefined && { share: kept.share }),
        ...(kept.without && { without: kept.without }),
      };
    }),
    guests: plan.guests.map((guest) => ({ ...guest })),
  };
}

/** Whether a person eats this dish at this meal every day by their own choice. */
export function isUsual(meal: Meal, recipe: Recipe, person: Person | undefined): boolean {
  if (!person || meal.slot === 'dinner') return false;
  const usual = person.usual[meal.slot]?.recipeId;
  return usual !== undefined && (usual === dishId(recipe) || usual === recipe.id);
}

export type Catalogue = {
  recipes: ReadonlyMap<Id, Recipe>;
  ingredients: ReadonlyMap<Id, Ingredient>;
};
/** A dish of a plan that this phone does not have (yet): from a newer app, or not synchronized. */
export interface UnknownDish {
  planId: Id;
  batchId: Id;
  recipeId: Id;
  cookDate: DateStr;
}
/**
 * The unknown dishes still to be cooked. Nobody here knows what they are made of: nothing is reserved
 * for them, and nothing is on the list.
 */
export const unknownDishes = (
  plans: readonly WeekPlan[],
  recipes: Catalogue['recipes'],
  ingredients: Catalogue['ingredients'],
  today: DateStr,
): UnknownDish[] =>
  plans.flatMap((plan) =>
    plan.batches
      .filter((batch) => !batch.cooked && batch.cookDate >= today)
      .filter((batch) => !isKnown({ recipes, ingredients }, batch))
      .map(({ id, recipeId, cookDate }) => ({ planId: plan.id, batchId: id, recipeId, cookDate })),
  );
/** Whether a batch can be calculated at all: its dish, and what the pot holds instead. */
export function isKnown(
  { recipes, ingredients }: Catalogue,
  batch: Pick<Batch, 'recipeId' | 'swaps'>,
): boolean {
  const recipe = potOf(recipes, batch);
  return !!recipe && recipe.items.every((row) => ingredients.has(row.ingredientId));
}
