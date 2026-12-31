import type { DateStr, Id, Ingredient, ListItem, Need, StockItem } from '../domain/types.ts';
import { notBuilt } from './not-built.ts';

/** The pack sizes to choose from; null or none = the ingredient's usual packs. */
export type PacksFor = (ingredientId: Id) => readonly { grams: number }[] | null;

/** Turns needs into whole packs: least grams first, then fewest packs. */
export const toPacks: (
  needs: Need[],
  packsFor: PacksFor,
  ctx: { ingredients: ReadonlyMap<Id, Ingredient>; shoppingDay: DateStr },
) => { items: ListItem[]; leftovers: StockItem[] } = () => notBuilt('toPacks');
