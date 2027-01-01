// The meals still to come that a person must not eat as planned: a rule, a food choice
// or a hidden dish that is newer than the plan. As `validateWeek` judges it.
import { useMemo, useSyncExternalStore } from 'react';
import type { Batch, DateStr, Id, Meal, Recipe } from '../../domain/types.ts';
import { usePort, useSnapshot, useToday, type Snapshot } from '../port.ts';
import { fitFor, isKnown, lactoseRows, mealKey, potOf, SLOTS, withoutFrom, type Fit } from './logic.ts';
import { planAt } from './plans.ts';
import { batchById } from './weekView.ts';

export interface AffectedMeal {
  key: string;
  planId: Id;
  meal: Meal;
  batch: Batch;
  recipe: Recipe;
  because: Fit['because'];
  /** The dish fits if these are left off the plate, which the plan does not do yet; as in the recipe. */
  leaveOut: Id[];
  /**
   * The pot holds a product for a food that this phone's recipe does not have: it was planned with
   * another version of the dish, and what this phone shows may not be what was bought.
   */
  otherRecipe: boolean;
}

/** `late`: also those of past days whose pot is not cooked yet, as somebody can still cook it. */
export function affectedMeals(
  s: Pick<Snapshot, 'plans' | 'planInfo' | 'people' | 'recipes' | 'ingredients'>,
  today: DateStr,
  late = false,
): AffectedMeal[] {
  const found = s.plans.flatMap((plan) =>
    plan.meals.flatMap((meal): AffectedMeal[] => {
      const batch = meal.kind === 'batch' ? batchById(plan, meal.batchId) : undefined;
      const recipe = batch && s.recipes.get(batch.recipeId);
      const person = s.people.find((p) => p.id === meal.personId);
      // What an unknown dish holds nobody here can say: the pages say that instead.
      if (!recipe || !isKnown(s, batch) || !person || planAt(s, meal.date) !== plan) return [];
      if (meal.date < today && !(late && !batch.cooked)) return [];
      // As the pot is cooked: lactose-free yoghurt instead of yoghurt.
      const pot = potOf(s.recipes, batch)!;
      const fit = fitFor(pot, person, s.ingredients);
      // A record of its cooking may name another dish than the one shown: what that one held counts
      // as much. Of the shown dish `asBought` has taken the versions out already.
      const recorded = (batch.records?.said ?? []).flatMap((one) =>
        one.recipeId === undefined || one.recipeId === batch.recipeId
          ? []
          : [potOf(s.recipes, { recipeId: one.recipeId, swaps: one.swaps })].flatMap((other) =>
              other
                ? lactoseRows(other, person, s.ingredients).filter((r) => s.ingredients.has(r.ingredientId))
                : [],
            ),
      );
      const cookedIn = [...lactoseRows(pot, person, s.ingredients), ...recorded].filter((row) => !row.plate);
      const lactose = new Set(cookedIn.map((row) => row.ingredientId));
      const because = [...fit.because, ...[...lactose].map((ingredientId) => ({ ingredientId }))];
      const without = because.length ? [] : withoutFrom(pot, person, s.ingredients, false, fit);
      const leaveOut = without.filter((id) => !meal.without?.includes(id));
      const otherRecipe =
        !batch.cooked &&
        Object.keys(batch.swaps ?? {}).some((id) => !recipe.items.some((row) => row.ingredientId === id));
      if (fit.fits && lactose.size === 0 && leaveOut.length === 0 && !otherRecipe) return [];
      return [{ key: mealKey(meal), planId: plan.id, meal, batch, recipe, because, leaveOut, otherRecipe }];
    }),
  );
  return found.sort(
    (a, b) =>
      a.meal.date.localeCompare(b.meal.date) || SLOTS.indexOf(a.meal.slot) - SLOTS.indexOf(b.meal.slot),
  );
}

/** Of the plans on the screen, but always by the newest rules, also those of the other phone. */
export function useAffected(late = false): AffectedMeal[] {
  const port = usePort();
  const today = useToday();
  const { plans, planInfo, recipes, ingredients } = useSnapshot((s) => s);
  const { people } = useSyncExternalStore(port.subscribe, port.getSnapshot);
  return useMemo(
    () => affectedMeals({ plans, planInfo, recipes, ingredients, people }, today, late),
    [plans, planInfo, recipes, ingredients, people, today, late],
  );
}
