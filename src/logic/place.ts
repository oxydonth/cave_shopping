// Where food is kept, and how much room it takes there. Follows docs/plans/WP-11.md, section 2.
import type { Id, Ingredient, StockItem } from '../domain/types.ts';
import { FREEZER_FACTOR } from './limits.ts';

/** Produce that suffers in the fridge. */
const NOT_IN_FRIDGE: ReadonlySet<Id> = new Set([
  'onion',
  'red-onion',
  'garlic',
  'potato-waxy',
  'potato-floury',
  'hokkaido-squash',
  'banana',
  'tomato',
  'cherry-tomato',
  'lemon',
  'orange',
  'avocado',
]);
/** So that own ingredients of these families are treated alike. */
const FAMILIES_NOT_IN_FRIDGE: ReadonlySet<string> = new Set(['onion', 'potato', 'tomato']);
const FRIDGE_ONCE_OPENED: ReadonlySet<string> = new Set(['cans', 'drinks', 'oils', 'breakfast']);
const FRIDGE_ONCE_OPENED_DAYS = 30;

const HERBS: ReadonlySet<Id> = new Set(['parsley', 'coriander-leaf', 'dill', 'mint', 'chives', 'basil']);
const HERB_FAMILIES: ReadonlySet<string> = new Set(['dill', 'mint']);

export const isFrozenGoods = (ingredient: Ingredient): boolean => ingredient.aisle === 'frozen';

/** Where a food is usually kept. */
export function defaultPlace(ingredient: Ingredient, opened: boolean): StockItem['place'] {
  const { id, aisle, family, keepsDays } = ingredient;
  if (isFrozenGoods(ingredient)) return 'freezer';
  if (aisle === 'meat' || aisle === 'fish' || aisle === 'dairy') return 'fridge';
  if (aisle === 'produce') {
    const outside =
      NOT_IN_FRIDGE.has(id) ||
      (id !== 'spring-onion' && family !== undefined && FAMILIES_NOT_IN_FRIDGE.has(family));
    return outside ? 'cupboard' : 'fridge';
  }
  const toFridge = opened && FRIDGE_ONCE_OPENED.has(aisle) && keepsDays.opened <= FRIDGE_ONCE_OPENED_DAYS;
  return toFridge ? 'fridge' : 'cupboard';
}

/** Room a food takes in the freezer, in grams of compact food; every sum against `freezerGrams` uses it. */
export function freezerSpace(ingredient: Ingredient, grams: number): number {
  const { id, aisle, family, labels } = ingredient;
  const herb = aisle === 'produce' && (HERBS.has(id) || (family !== undefined && HERB_FAMILIES.has(family)));
  if (aisle === 'bakery' || herb) return grams * FREEZER_FACTOR.breadAndHerbs;
  const meatOrFish = ingredient.rawAnimal || labels.includes('meat') || labels.includes('fish');
  if (isFrozenGoods(ingredient) && !meatOrFish) return grams * FREEZER_FACTOR.frozenVegetables;
  return grams * FREEZER_FACTOR.other;
}
