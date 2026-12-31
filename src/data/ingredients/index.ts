// What the app knows about foods. ingredients.json is built by
// tools/nutrition/build.mjs; ids are fixed and never reused.
import type { Id, Ingredient } from '../../domain/types.ts';
import data from './ingredients.json' with { type: 'json' };

export type { Aisle } from './lists.ts';
export { AISLES, FAMILIES, VINEGAR } from './lists.ts';
export { IDS_BY_AISLE, INGREDIENT_IDS } from './ids.ts';
export { attribution } from './attribution.ts';

export const ingredients: ReadonlyMap<Id, Ingredient> = new Map(
  (data.ingredients as Ingredient[]).map((ingredient) => [ingredient.id, ingredient]),
);
