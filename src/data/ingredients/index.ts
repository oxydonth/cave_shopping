// Stub until WP2.
import type { Id, Ingredient } from '../../domain/types.ts';

export type Aisle = string;

export const ingredients: ReadonlyMap<Id, Ingredient> = new Map();
export const AISLES: { id: Aisle; de: string; en: string }[] = [];
