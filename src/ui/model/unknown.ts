// Dishes of a plan that this phone cannot calculate (WP-4, "Dishes that this phone does
// not know"): from a newer app, or not here yet.
import type { DateStr, Id, Recipe, Slot, WeekPlan } from '../../domain/types.ts';
import type { Snapshot } from '../port.ts';
import { mealKey, unknownDishes } from './logic.ts';
import { mealsOf } from './recipeView.ts';

export interface UnknownMeal {
  batchId: Id;
  /** The first meal of the dish: what the swap screen takes. */
  mealKey: string;
  date: DateStr;
  slot: Slot;
  /** There if only one of its foods is unknown: then it has a name. */
  recipe?: Recipe;
}

/** Those still to be cooked, by day. One that nobody eats is left out: nothing is cooked for it. */
export function unknownMeals(
  s: Pick<Snapshot, 'recipes' | 'ingredients'>,
  plans: readonly WeekPlan[],
  today: DateStr,
): UnknownMeal[] {
  return unknownDishes(plans, s.recipes, s.ingredients, today)
    .flatMap(({ planId, batchId, recipeId }): UnknownMeal[] => {
      const plan = plans.find((p) => p.id === planId)!;
      const [meal] = mealsOf(plan, batchId);
      if (!meal) return [];
      const recipe = s.recipes.get(recipeId);
      const { date, slot } = meal;
      return [{ batchId, mealKey: mealKey(meal), date, slot, ...(recipe && { recipe }) }];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}
