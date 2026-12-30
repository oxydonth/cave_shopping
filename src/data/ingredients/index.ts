// Stub until WP2.
import type { Avoid, Id, Ingredient } from '../../domain/types.ts';

export type Aisle = string;

export const ingredients: ReadonlyMap<Id, Ingredient> = new Map();
export const AISLES: { id: Aisle; de: string; en: string }[] = [];
export const FAMILIES: { id: string; de: string; en: string }[] = [];
export const VINEGAR: { itself: Avoid['what'][]; contains: Id[] } = { itself: [], contains: [] };
export const attribution: string = '';
