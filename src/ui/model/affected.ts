// The meals still to come that a person must not eat as planned: a rule, a food choice
// or a hidden dish that is newer than the plan. As `validateWeek` judges it.
import { useMemo, useSyncExternalStore } from 'react';
import type { Batch, DateStr, Id, Meal, Recipe } from '../../domain/types.ts';
import { usePort, useSnapshot, useToday, type Snapshot } from '../port.ts';
import { fitFor, isKnown, mealKey, SLOTS, type Fit } from './logic.ts';
import { planAt } from './plans.ts';
import { batchById } from './weekView.ts';

export interface AffectedMeal {
  key: string;
  planId: Id;
  meal: Meal;
  batch: Batch;
  recipe: Recipe;
  because: Fit['because'];
  /** The dish fits if these are left off the plate, which the plan does not do yet. */
  leaveOut: Id[];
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
      if (!recipe || !isKnown(s, recipe.id) || !person || planAt(s, meal.date) !== plan) return [];
      if (meal.date < today && !(late && !batch.cooked)) return [];
      // As the pot is cooked: lactose-free yoghurt instead of yoghurt.
      const inPot = (id: Id) => batch.swaps?.[id] ?? id;
      const items = recipe.items.map((row) => ({ ...row, ingredientId: inPot(row.ingredientId) }));
      const { fits, because, without } = fitFor({ ...recipe, items }, person, s.ingredients);
      const left = new Set(meal.without?.map(inPot));
      const leaveOut = without.filter((id) => !left.has(id));
      if (fits && leaveOut.length === 0) return [];
      return [{ key: mealKey(meal), planId: plan.id, meal, batch, recipe, because, leaveOut }];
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
