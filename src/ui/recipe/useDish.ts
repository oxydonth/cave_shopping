// What both the recipe page and the cooking page show of a dish: from the plan if a
// batch is named, else for 2 servings.
import type { Id } from '../../domain/types.ts';
import { toCheck } from '../model/lactose.ts';
import { batchItems, isKnown, itemsForBatch, potOf, swapsFor, type CookItem } from '../model/logic.ts';
import { findBatch, guestsOf, mealsOf } from '../model/recipeView.ts';
import { useSnapshot } from '../port.ts';

export function useDish(recipeId: Id | null, batchId: Id | null) {
  const s = useSnapshot((snapshot) => snapshot);
  const found = batchId ? findBatch(s.plans, batchId) : null;
  // A link to a batch that has another dish by now does not borrow its amounts.
  const planned = found && (recipeId === null || found.batch.recipeId === recipeId) ? found : null;
  const id = planned?.batch.recipeId ?? recipeId ?? '';
  const recipe = isKnown(s, planned?.batch ?? { recipeId: id }) ? s.recipes.get(id) : undefined;
  const meals = planned ? mealsOf(planned.plan, planned.batch.id) : [];
  // A pot holds what is stored. Without one, the dish as it would be cooked for everyone.
  const swaps = planned ? planned.batch.swaps : recipe && swapsFor(recipe, s.people, s.ingredients);
  const eaters = planned ? s.people.filter((p) => meals.some((m) => m.personId === p.id)) : s.people;
  const pot = recipe && potOf(s.recipes, { recipeId: id, ...(swaps && { swaps }) });
  const items: CookItem[] = !recipe
    ? []
    : planned
      ? itemsForBatch(planned.plan, planned.batch.id, s.recipes, s.ingredients)
      : batchItems(recipe, 1, s.ingredients, swaps).map(({ plate, ...item }) => ({
          ...item,
          ...(plate && { plate: [] }),
        }));
  return {
    s,
    recipe,
    items,
    batch: planned?.batch,
    meals,
    /** Food to check the pack of. */
    check: pot ? toCheck(pot, eaters, s.ingredients) : [],
    guests: planned ? guestsOf(planned.plan, planned.batch) : [],
  };
}
