// A dish as one pot is really cooked: `Batch.swaps` applied to the recipe. Everything that asks what a
// pot holds goes through here; a pot without swaps is the recipe itself, the same object.
import type { Batch, Id, Recipe, Swaps } from '../domain/types.ts';

type Row = Recipe['items'][number];
/** A row whose food was replaced says which one the recipe names. */
export type PotRow = Row & { insteadOf?: Id };

/**
 * The food by which the recipe, `Meal.without` and the marks in the steps know a row, whatever the pot
 * holds instead.
 */
export const recipeFood = (row: { ingredientId: Id; insteadOf?: Id }): Id =>
  row.insteadOf ?? row.ingredientId;

/** Only what changes something in this dish, in the order of its rows. */
const changesIn = (recipe: Recipe, swaps: Swaps): [Id, Id][] => {
  const ids = new Set(recipe.items.map((row) => row.ingredientId));
  return [...ids].flatMap((id): [Id, Id][] => {
    const used = Object.hasOwn(swaps, id) ? swaps[id]! : id;
    return used === id ? [] : [[id, used]];
  });
};

const pots = new WeakMap<Recipe, Map<string, Recipe>>();

/** The same object for the same recipe and swaps, so that results can be kept by it. */
export function potRecipe(recipe: Recipe, swaps: Swaps | undefined): Recipe {
  if (!swaps) return recipe;
  const changes = changesIn(recipe, swaps);
  if (changes.length === 0) return recipe;
  let known = pots.get(recipe);
  if (!known) pots.set(recipe, (known = new Map()));
  const key = JSON.stringify(changes);
  let pot = known.get(key);
  if (!pot) {
    const used = new Map(changes);
    const items = recipe.items.map((row): PotRow => {
      const ingredientId = used.get(row.ingredientId);
      return ingredientId === undefined ? row : { ...row, ingredientId, insteadOf: row.ingredientId };
    });
    known.set(key, (pot = { ...recipe, items }));
  }
  return pot;
}

/** What this batch is made of; undefined for a dish that this phone does not know. */
export function potOf(
  recipes: ReadonlyMap<Id, Recipe>,
  { recipeId, swaps }: Pick<Batch, 'recipeId' | 'swaps'>,
): Recipe | undefined {
  const recipe = recipes.get(recipeId);
  return recipe && potRecipe(recipe, swaps);
}
