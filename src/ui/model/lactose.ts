// Food that holds little lactose and has no lactose-free version: what was planned is said, and
// that the pack is to be checked (docs/plans/lactose-free.md). Nothing here calls a food safe.
import type { Id, Person, Recipe } from '../../domain/types.ts';
import { isAvoided, needsLactoseFree, versionFor } from '../../logic/fit.ts';
import { currentPlans } from './deriveList.ts';
import { eatersOf, potOf } from './logic.ts';
import type { Snapshot } from '../port.ts';

/** The foods of this pot that one of these eaters has not ticked and that have no version. */
export function toCheck(pot: Recipe, eaters: readonly Person[], ingredients: Snapshot['ingredients']): Id[] {
  const found = pot.items.flatMap((row) => {
    const food = ingredients.get(row.ingredientId);
    // Food of which nobody knows how much it holds does not fit at all, and is warned of.
    if (!food || food.lactose === undefined || versionFor(food, ingredients)) return [];
    const isAsked = eaters.some(
      (person) => needsLactoseFree(food, person) && !(row.plate && isAvoided(row, food, person.avoids)),
    );
    return isAsked ? [row.ingredientId] : [];
  });
  return [...new Set(found)];
}

/** For the shopping list: `planId|ingredientId` of every food that a pot still to cook asks about. */
export function toCheckOnList(
  s: Pick<Snapshot, 'plans' | 'planInfo' | 'people' | 'recipes' | 'ingredients'>,
): string[] {
  const found = currentPlans(s).flatMap((plan) =>
    plan.batches.flatMap((batch) => {
      const pot = batch.cooked ? undefined : potOf(s.recipes, batch);
      if (!pot) return [];
      const eaters = eatersOf(batch, plan.meals, s.people);
      return toCheck(pot, eaters, s.ingredients).map((id) => `${plan.id}|${id}`);
    }),
  );
  return [...new Set(found)].sort();
}
