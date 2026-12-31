import type {
  DateStr,
  Id,
  Ingredient,
  ListItem,
  Need,
  Recipe,
  StockItem,
  WeekPlan,
} from '../domain/types.ts';
import { notBuilt } from './not-built.ts';

export interface AllocateOptions {
  /** Other plans with uncooked batches; all are served in date order. */
  open?: WeekPlan[];
  /** Only this batch, as if it were cooked today; all others keep what is reserved for them. */
  batchId?: Id;
  /** Room left in the freezer this week. Without it there is no limit. */
  freezerGrams?: number;
}
export interface StockUse {
  stockId: Id;
  ingredientId: Id;
  batchId: Id;
  date: DateStr;
  grams: number;
  /** Freeze it before it expires and thaw it for this use. */
  freeze?: true;
}
export interface Allocation {
  uses: StockUse[];
  free: StockItem[];
  /** One entry per ingredient, enough to cook everything; `refill` marks a mere top-up of a speciality item. */
  needs: Need[];
  /** One entry per use that must not be bought yet, with the day it is for. */
  later: Need[];
}
type Allocate<Result> = (
  plan: WeekPlan,
  stock: StockItem[],
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: ReadonlyMap<Id, Ingredient>,
  today: DateStr,
  opts?: AllocateOptions,
) => Result;

/** Which stock serves which meal, and what is missing. */
export const allocate: Allocate<Allocation> = () => notBuilt('allocate');
export const needs: Allocate<Need[]> = () => notBuilt('needs');

/** Room a food takes in the freezer; every sum against `freezerGrams` uses it. */
export const freezerSpace: (ingredient: Ingredient, grams: number) => number = () => notBuilt('freezerSpace');

/** Adds what was bought (`checkedPacks`, else `packs`) to the stock. */
export const stockAfterShopping: (
  items: ListItem[],
  stock: StockItem[],
  ingredients: ReadonlyMap<Id, Ingredient>,
  today: DateStr,
) => StockItem[] = () => notBuilt('stockAfterShopping');

/** Takes out what a batch uses. Pass the other plans in `open`, or their reservations are not respected. */
export const stockAfterCooking: (
  plan: WeekPlan,
  batchId: Id,
  stock: StockItem[],
  recipes: ReadonlyMap<Id, Recipe>,
  ingredients: ReadonlyMap<Id, Ingredient>,
  today: DateStr,
  opts?: Pick<AllocateOptions, 'open'>,
) => StockItem[] = () => notBuilt('stockAfterCooking');
