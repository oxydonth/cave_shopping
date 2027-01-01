// What people eat can change while a week runs. Kept meals that are still to come follow them.
import type { Batch, Id, Meal, WeekInput } from '../../domain/types.ts';
import { fitFor, isExcluded, lactoseRows, withoutFrom } from '../fit.ts';
import { fixedParts, isKnown } from '../fixed.ts';
import { potOf } from '../pot.ts';
import { isDue, withSwaps } from '../swaps.ts';

/**
 * The input with kept meals as the people can have them now, unless they are known to be eaten: without
 * what they leave off the plate, from pots made for them. `refused` are the meals of an excluded dish, or
 * from a pot that has got ordinary milk products by now for somebody who needs lactose-free ones; they
 * are no longer kept, so that another dish is found, also when the pot is ready. `replaced` are pots of
 * the second kind that are not cooked again: the same dish made anew is another pot with its own id, as
 * the old one may stand on the stove.
 */
export function withTastes(input: WeekInput): { input: WeekInput; refused: Meal[]; replaced: Id[] } {
  const { people, recipes, ingredients, today } = input;
  const isMade = (batch: Batch) => isDue(batch, today);
  const keep = withSwaps(input.keep, people, recipes, ingredients, isMade);
  const fixed = fixedParts(keep, today, input.eaten);
  const batches = new Map(keep.batches.map((batch) => [batch.id, batch]));
  const personById = new Map(people.map((person) => [person.id, person]));
  const refused: Meal[] = [];
  const unsafe = new Set<Id>();
  const meals: Meal[] = [];
  for (const meal of keep.meals) {
    const batch: Batch | undefined = batches.get(meal.batchId ?? '');
    const person = personById.get(meal.personId);
    if (
      meal.kind !== 'batch' ||
      !batch ||
      !person ||
      fixed.eaten(meal) ||
      !isKnown({ recipes, ingredients }, batch)
    ) {
      meals.push(meal);
      continue;
    }
    const pot = potOf(recipes, batch)!;
    const fit = fitFor(pot, person, ingredients);
    // Food that is only avoided cannot be left out of a pot; the check names it. Lactose counts also
    // beside such food, and where no product could take its place.
    const isLactose = lactoseRows(pot, person, ingredients).some((row) => !row.plate);
    if (isLactose || isExcluded(pot, person, ingredients)) {
      refused.push(meal);
      if (isLactose) unsafe.add(batch.id);
      continue;
    }
    const without = withoutFrom(pot, person, ingredients, true, fit);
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
  const replaced = [...unsafe].filter((id) => !left.some((batch) => batch.id === id));
  return { input: { ...input, keep: { batches: left, meals } }, refused, replaced };
}
