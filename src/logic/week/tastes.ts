// Tastes can change while a week runs. Kept meals that are still to come follow them.
import type { Meal, WeekInput } from '../../domain/types.ts';
import { fitFor } from '../fit.ts';
import { fixedParts, isKnown } from '../fixed.ts';

/** The input with `without` as the people want it now, on kept meals that nobody has eaten yet. */
export function withTastes(input: WeekInput): WeekInput {
  const { people, recipes, ingredients, keep, today } = input;
  const fixed = fixedParts(keep, today);
  const batches = new Map(keep.batches.map((batch) => [batch.id, batch]));
  const personById = new Map(people.map((person) => [person.id, person]));
  const meals = keep.meals.map((meal): Meal => {
    const batch = batches.get(meal.batchId ?? '');
    const person = personById.get(meal.personId);
    if (meal.kind !== 'batch' || !batch || !person || fixed.eaten(meal, batch)) return meal;
    if (!isKnown({ recipes, ingredients }, batch.recipeId)) return meal;
    const { fits, without } = fitFor(recipes.get(batch.recipeId)!, person, ingredients);
    // What is cooked into the dish cannot be left out; the check names it.
    if (!fits) return meal;
    const next = { ...meal, without };
    if (without.length === 0) delete (next as Meal).without;
    return next;
  });
  return { ...input, keep: { ...keep, meals } };
}
