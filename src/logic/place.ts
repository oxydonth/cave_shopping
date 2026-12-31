import type { Ingredient, StockItem } from '../domain/types.ts';
import { notBuilt } from './not-built.ts';

/** Where a food is usually kept. */
export const defaultPlace: (ingredient: Ingredient, opened: boolean) => StockItem['place'] = () =>
  notBuilt('defaultPlace');
