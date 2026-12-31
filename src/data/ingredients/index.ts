// What the app knows about foods. The ingredient data itself follows with the
// generated ingredients.json; ids, aisles and families are final.
import type { Id, Ingredient } from '../../domain/types.ts';

export type { Aisle } from './lists.ts';
export { AISLES, FAMILIES, VINEGAR } from './lists.ts';
export { IDS_BY_AISLE, INGREDIENT_IDS } from './ids.ts';

export const ingredients: ReadonlyMap<Id, Ingredient> = new Map();

/** Shown by the app wherever it names its sources. */
export const attribution =
  'Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 – Deutsche Nährstoffdatenbank. ' +
  'DOI 10.25826/Data20251217-134202-0 (https://doi.org/10.25826/Data20251217-134202-0). ' +
  'CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Changed: selection of foods, energy recalculated.';
