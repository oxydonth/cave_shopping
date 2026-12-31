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

export interface Fixed {
  /** Before the day of the change: eaten already. */
  past(date: DateStr): boolean;
  /** Eaten already: before that day, or on it from a kept dish that was cooked the same day. */
  eaten(meal: Meal, batch: Batch): boolean;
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
export function fixedParts(keep: Keep | undefined, from: DateStr | undefined): Fixed {
  const batches = new Map((keep?.batches ?? []).map((batch) => [batch.id, batch]));
  const meals = new Map((keep?.meals ?? []).map((meal) => [mealKey(meal), meal]));
  // A share is a part of a certain amount, so whoever fixes it fixes the amount too.
  const shared = new Set(
    (keep?.meals ?? []).flatMap((meal) => (meal.share !== undefined ? [meal.batchId] : [])),
  );
  const isPast = (date: DateStr) => from !== undefined && date < from;
  const batch = ({ id, cooked, cookDate }: Batch) =>
    !!cooked || isPast(cookDate) || (batches.get(id)?.scale ?? 0) > 0 || shared.has(id);
  // Leftovers of an older dish may still be waiting for the evening, so on that day they are not over.
  const isEatenToday = (meal: Meal, { cooked, cookDate }: Batch) =>
    meal.date === from && !!cooked && cookDate === from && meals.get(mealKey(meal))?.share !== undefined;
  return {
    past: isPast,
    eaten: (meal, one) => isPast(meal.date) || isEatenToday(meal, one),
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
/** Whether a batch can be calculated at all. */
export function isKnown({ recipes, ingredients }: Catalogue, recipeId: Id): boolean {
  const recipe = recipes.get(recipeId);
  return !!recipe && recipe.items.every((row) => ingredients.has(row.ingredientId));
}
