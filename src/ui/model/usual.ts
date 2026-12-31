// "Every day" (WP-6): the dish a person eats in one slot until they stop.
import type { DateStr, Id, Ingredient, Person, Recipe, Slot, WeekPlan } from '../../domain/types.ts';
import { dishId, fitFor, nutrition } from './logic.ts';

export type UsualSlot = keyof Person['usual'];
export const USUAL_SLOTS = ['breakfast', 'lunch', 'snack'] as const satisfies readonly UsualSlot[];
export const isUsualSlot = (slot: Slot): slot is UsualSlot => slot !== 'dinner';

/** Below or above this much left a day for the other meals, the screen says so. */
const LEFT_LITTLE = 700;
const LEFT_MUCH = 2400;

/** The newest version of the usual dish, and whether it still fits this person. */
export function usualDish(
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: ReadonlyMap<Id, Ingredient>,
  person: Person,
  root: Id,
): { recipe: Recipe; fits: boolean; without: Id[] } | undefined {
  const recipe = [...recipes.values()].findLast((r) => dishId(r) === root && !r.retired);
  if (!recipe) return undefined;
  const { fits, without } = fitFor(recipe, person, ingredients);
  return { recipe, fits, without };
}

/** kcal a day left for the other meals, if that is very little or very much; else `null`. */
export function leftForOthers(
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: ReadonlyMap<Id, Ingredient>,
  person: Person,
): number | null {
  const used = USUAL_SLOTS.reduce((sum, slot) => {
    const usual = person.usual[slot];
    const found = usual && usualDish(recipes, ingredients, person, usual.recipeId);
    return found ? sum + nutrition(found.recipe, usual.servings / 2, ingredients).kcal : sum;
  }, 0);
  const left = person.dailyKcal - person.bufferKcal - used;
  return left < LEFT_LITTLE || left > LEFT_MUCH ? Math.max(0, left) : null;
}

/** A day from today on on which the plan does not yet have a usual dish. */
export function usualMissing(
  plan: WeekPlan,
  dates: readonly DateStr[],
  people: readonly Person[],
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: ReadonlyMap<Id, Ingredient>,
): boolean {
  return people.some((person) =>
    USUAL_SLOTS.some((slot) => {
      const usual = person.usual[slot];
      if (!usual || !usualDish(recipes, ingredients, person, usual.recipeId)?.fits) return false;
      return dates.some((date) => {
        const meal = plan.meals.find((m) => m.personId === person.id && m.date === date && m.slot === slot);
        if (!meal) return true;
        // A meal out or a skipped one wins.
        if (meal.kind !== 'batch') return false;
        const batch = plan.batches.findLast((b) => b.id === meal.batchId);
        const recipe = batch && recipes.get(batch.recipeId);
        return !batch?.cooked && (!recipe || dishId(recipe) !== usual.recipeId);
      });
    }),
  );
}
