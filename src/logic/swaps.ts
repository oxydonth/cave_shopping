// Which food a pot really gets: what a person chose, and lactose-free products for whoever needs them.
// One product per pot, for everybody. Rules: docs/plans/lactose-free.md, section 3.
import type {
  Ask,
  Batch,
  DateStr,
  Id,
  Ingredient,
  Meal,
  Person,
  Recipe,
  Swaps,
  WeekPlan,
} from '../domain/types.ts';
import { isAvoided, needsLactoseFree, versionFor } from './fit.ts';

type Recipes = ReadonlyMap<Id, Recipe>;
type Ingredients = ReadonlyMap<Id, Ingredient>;

/**
 * The swaps of one pot for these eaters: chosen ones stay, versions are worked out anew. `chosen` are
 * the stored swaps; a version among them counts as the food it replaces.
 */
export function swapsFor(
  recipe: Recipe,
  eaters: readonly Person[],
  ingredients: Ingredients,
  chosen: Swaps = {},
): Swaps {
  const swaps: Swaps = {};
  for (const id of new Set(recipe.items.map((row) => row.ingredientId))) {
    let used = Object.hasOwn(chosen, id) ? chosen[id]! : id;
    const stored = ingredients.get(used);
    if (used !== id && stored?.lactose === 'free' && stored.versionOf !== undefined) used = stored.versionOf;
    const food = ingredients.get(used);
    const version = food && versionFor(food, ingredients);
    if (version) {
      const rows = recipe.items.filter((row) => row.ingredientId === id);
      // Who leaves it off the plate needs no other product for it.
      const isNeeded = eaters.some(
        (person) =>
          needsLactoseFree(food, person) &&
          rows.some((row) => !(row.plate && isAvoided(row, food, person.avoids))),
      );
      if (isNeeded) used = version.id;
    }
    if (used !== id) swaps[id] = used;
  }
  return swaps;
}

const isSame = (a: Swaps, b: Swaps = {}): boolean => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((id) => a[id] === b[id]);
};

const eatersOf = (batch: Batch, meals: readonly Meal[], people: readonly Person[]): Person[] =>
  people.filter((person) =>
    meals.some((meal) => meal.kind === 'batch' && meal.batchId === batch.id && meal.personId === person.id),
  );

const hasSwaps = (batches: readonly Batch[], people: readonly Person[]): boolean =>
  people.some((person) => person.lactoseFree) || batches.some((batch) => batch.swaps);

/**
 * The plan with every pot as its eaters need it, except those of which `isSettled` says that the
 * products are chosen already. The same object if nothing changes.
 */
export function withSwaps<Week extends Pick<WeekPlan, 'batches' | 'meals'>>(
  plan: Week,
  people: readonly Person[],
  recipes: Recipes,
  ingredients: Ingredients,
  isSettled: (batch: Batch) => boolean,
): Week {
  if (!hasSwaps(plan.batches, people)) return plan;
  let isChanged = false;
  const batches = plan.batches.map((batch) => {
    const recipe = recipes.get(batch.recipeId);
    if (!recipe || isSettled(batch)) return batch;
    const swaps = swapsFor(recipe, eatersOf(batch, plan.meals, people), ingredients, batch.swaps);
    if (isSame(swaps, batch.swaps)) return batch;
    isChanged = true;
    const next: Batch = { ...batch, swaps };
    if (Object.keys(swaps).length === 0) delete next.swaps;
    return next;
  });
  return isChanged ? { ...plan, batches } : plan;
}

/** Cooked, or due by today and so perhaps cooked: the pot keeps the swaps that are stored. */
export const isDue = (batch: Pick<Batch, 'cooked' | 'cookDate'>, today: DateStr): boolean =>
  !!batch.cooked || batch.cookDate <= today;

/**
 * All pots after today as their eaters need them. `ask` names, by the recipe's ids, the foods of a pot
 * that is due and not marked as cooked for which a version would be new; no answer means the ordinary one.
 */
export function deriveSwaps(
  plan: WeekPlan,
  people: readonly Person[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
): { plan: WeekPlan; ask: Ask[] } {
  if (!hasSwaps(plan.batches, people)) return { plan, ask: [] };
  const ask = plan.batches.flatMap((batch): Ask[] => {
    const recipe = recipes.get(batch.recipeId);
    if (!recipe || batch.cooked || !isDue(batch, today)) return [];
    const wanted = swapsFor(recipe, eatersOf(batch, plan.meals, people), ingredients, batch.swaps);
    const foods = Object.keys(wanted).filter(
      (id) => wanted[id] !== batch.swaps?.[id] && ingredients.get(wanted[id]!)?.lactose === 'free',
    );
    return foods.length > 0 ? [{ batchId: batch.id, foods }] : [];
  });
  return { plan: withSwaps(plan, people, recipes, ingredients, (batch) => isDue(batch, today)), ask };
}
