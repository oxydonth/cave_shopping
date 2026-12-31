// The one place screens import planning logic from: src/logic (WP4). `buildWeek` is
// not here but `AppPort.build`, and `eatOut` runs in the planner's worker. One thing
// is added here until it is in there: the lactose-free fields of step L1
// (`Batch.swaps`, `insteadOf`, `checkPack`).
import type { Batch, Id, Ingredient, Person, Recipe, WeekPlan } from '../../domain/types.ts';
import * as fit from '../../logic/fit.ts';
import * as amounts from '../../logic/nutrition.ts';

export { addDays, diffDays, weekday, weekStartOf } from '../../domain/dates.ts';
export { eatOut, type EatOutContext, type EatOutOption } from '../../logic/eatOut.ts';
export { allowedFor, recipeLabels } from '../../logic/fit.ts';
export { isKnown, unknownDishes, type UnknownDish } from '../../logic/fixed.ts';
export { REGIONS, shopOpen, shoppingDayFor } from '../../logic/holidays.ts';
export { BUFFER_MAX, LABELS, plannedKcal, SLOTS } from '../../logic/limits.ts';
export { guestShare } from '../../logic/nutrition.ts';
export {
  batchItems,
  dishId,
  guestKey,
  isByPlanner,
  mealKey,
  nutrition,
  outKcal,
} from '../../logic/nutrition.ts';
export type { BatchItem, Nutrients } from '../../logic/nutrition.ts';
export { toPacks, type PacksFor } from '../../logic/packs.ts';
export { plateGrams } from '../../logic/plate.ts';
export {
  createPortioner,
  setPortions,
  type Portioned,
  type Portioner,
  type PortionOptions,
} from '../../logic/portions.ts';
export {
  allocate,
  needs,
  stockAfterCooking,
  stockAfterShopping,
  type AllocateOptions,
  type Allocation,
  type StockUse,
} from '../../logic/stock.ts';
export { checkPeople, validateWeek, type ValidateOptions } from '../../logic/validate.ts';

// ---------------------------------------------------------------- lactose-free

export type CookItem = amounts.CookItem & {
  /** The recipe's food that the pot's `swaps` replaced. */
  insteadOf?: Id;
};
export type Fit = fit.Fit & {
  /** Little lactose that the person has not ticked: "Check the pack". */
  checkPack?: Id[];
};

/**
 * The plan and recipes with the pot's `swaps` applied, as that pot is cooked. A
 * meal's `without` keeps the recipe's id (ARCHITECTURE.md), so it is swapped too:
 * who goes without yoghurt gets no lactose-free yoghurt either.
 */
function cooked(
  plan: WeekPlan,
  batch: Batch | undefined,
  recipes: ReadonlyMap<Id, Recipe>,
): { plan: WeekPlan; recipes: ReadonlyMap<Id, Recipe> } {
  const swaps = batch?.swaps;
  const recipe = swaps && recipes.get(batch.recipeId);
  if (!recipe) return { plan, recipes };
  const swap = (id: Id) => swaps[id] ?? id;
  const items = recipe.items.map((r) => ({ ...r, ingredientId: swap(r.ingredientId) }));
  const meals = plan.meals.map((m) =>
    m.batchId === batch.id && m.without ? { ...m, without: m.without.map(swap) } : m,
  );
  return { plan: { ...plan, meals }, recipes: new Map(recipes).set(recipe.id, { ...recipe, items }) };
}

export const mealNutrition: typeof amounts.mealNutrition = (plan, key, recipes, ingredients, people) => {
  const meal = plan.meals.find((m) => amounts.mealKey(m) === key);
  const batch = plan.batches.find((b) => b.id === meal?.batchId);
  const pot = cooked(plan, batch, recipes);
  return amounts.mealNutrition(pot.plan, key, pot.recipes, ingredients, people);
};

export function itemsForBatch(...args: Parameters<typeof amounts.itemsForBatch>): CookItem[] {
  const [plan, batchId, recipes, ingredients] = args;
  const batch = plan.batches.find((b) => b.id === batchId);
  const pot = cooked(plan, batch, recipes);
  const rows: CookItem[] = amounts.itemsForBatch(pot.plan, batchId, pot.recipes, ingredients);
  const swaps = Object.entries(batch?.swaps ?? {});
  return rows.map((row) => {
    const from = swaps.find(([, to]) => to === row.ingredientId)?.[0];
    return from ? { ...row, insteadOf: from } : row;
  });
}

export function fitFor(
  recipe: Recipe,
  person: Parameters<typeof fit.fitFor>[1] & Pick<Person, 'lactoseFree'>,
  ingredients: ReadonlyMap<Id, Ingredient>,
): Fit {
  const found = fit.fitFor(recipe, person, ingredients);
  if (!found.fits || !person.lactoseFree) return found;
  const checkPack = recipe.items
    .map((row) => row.ingredientId)
    .filter((id) => {
      const group = ingredients.get(id)?.lactose;
      return group !== undefined && group !== 'free' && !person.lactoseFree!.fine.includes(group);
    });
  return checkPack.length ? { ...found, checkPack } : found;
}
