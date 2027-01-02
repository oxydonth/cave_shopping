// What we have looked at ourselves in Aldi Nord's range: the product and our food, or that it
// is none of ours. An entry holds only while the shop gives the same title and pack.
import type { Id } from '../domain/types.ts';
import list from './known/aldi-nord.json' with { type: 'json' };

/**
 * Article number, title, pack text, our food (null: none; a list where one article is
 * sold as several); of a food then the price and pack when we
 * looked, which the test checks the food against, and the product page's name where the
 * product stands on no category page.
 */
export type KnownProduct = [
  articleNo: string,
  title: string,
  packText: string,
  food: Id | Id[] | null,
  priceCents?: number,
  pack?: { amount: number; unit: string; loose: boolean } | null,
  page?: string,
];

export const knownProducts = list as KnownProduct[];
const byArticle = new Map(knownProducts.map((entry) => [entry[0], entry]));

/** Our foods, empty for none of ours, undefined where our list says nothing about this product. */
export function knownFoods(product: {
  chain?: string;
  articleNo?: string;
  title: string;
  packText?: string;
}): Id[] | undefined {
  if (product.chain !== 'aldi-nord' || !product.articleNo) return undefined;
  const entry = byArticle.get(product.articleNo);
  if (!entry || entry[1] !== product.title || entry[2] !== product.packText) return undefined;
  return [entry[3] ?? []].flat();
}
