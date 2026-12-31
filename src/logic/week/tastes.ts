// What people eat can change while a week runs. Kept meals that are still to come follow them.
import type { Batch, Meal, WeekInput } from '../../domain/types.ts';
import { fitFor, isExcluded, leftOffPlate } from '../fit.ts';
import { fixedParts, isKnown } from '../fixed.ts';

/**
 * The input with kept meals as the people can have them now, unless they are known to be eaten: without
 * what they leave off the plate. `refused` are the meals of an excluded dish; they are no longer kept, so
 * that another dish is found, also when the pot is ready.
 */
export function withTastes(input: WeekInput): { input: WeekInput; refused: Meal[] } {
  const { people, recipes, ingredients, keep, today } = input;
  const fixed = fixedParts(keep, today, input.eaten);
  const batches = new Map(keep.batches.map((batch) => [batch.id, batch]));
  const personById = new Map(people.map((person) => [person.id, person]));
  const refused: Meal[] = [];
  const meals: Meal[] = [];
  for (const meal of keep.meals) {
    const batch: Batch | undefined = batches.get(meal.batchId ?? '');
    const person = personById.get(meal.personId);
    if (
      meal.kind !== 'batch' ||
      !batch ||
      !person ||
      fixed.eaten(meal) ||
      !isKnown({ recipes, ingredients }, batch.recipeId)
    ) {
      meals.push(meal);
      continue;
    }
    const recipe = recipes.get(batch.recipeId)!;
    if (isExcluded(recipe, person, ingredients)) {
      refused.push(meal);
      continue;
    }
    const fit = fitFor(recipe, person, ingredients);
    // Avoided food in the pot cannot be left out; the check names it.
    const without = fit.fits ? fit.without : leftOffPlate(recipe, person, ingredients);
    const next: Meal = { ...meal, without };
    if (without.length === 0) delete next.without;
    meals.push(next);
  }
  // A dish that is not cooked yet and has lost everybody is not cooked at all. One that never had meals
  // was chosen for its day and stays.
  const lost = new Set(refused.map((meal) => meal.batchId));
  const used = new Set(meals.map((meal) => meal.batchId));
  const left = keep.batches.filter(
    (batch) => fixed.ready(batch) || !lost.has(batch.id) || used.has(batch.id),
  );
  return { input: { ...input, keep: { batches: left, meals } }, refused };
}
