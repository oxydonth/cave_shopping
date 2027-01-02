// What an offer or a receipt says about a shop's prices.
import { ingredients as builtIn } from '../data/ingredients/index.ts';
import { diffDays } from '../domain/dates.ts';
import type { Id, Ingredient, MatchResult, Offer, PricePoint, Receipt, ShopPrice } from '../domain/types.ts';
import { titleKey } from './match.ts';
import { packGrams } from './units.ts';

const USUAL_AGAIN_DAYS = 30;

/** A loose price per kg, whole cents, never rounded down. */
export const perKg = (priceCents: number, grams: number) => Math.ceil((priceCents * 1000) / grams);

const isOrganic = (key: string | null) => key?.split('|')[3] === 'bio';

/** What the shop publishes, as prices of every food it is certainly. */
export function pointsFromShop(
  prices: ShopPrice[],
  matches: ReadonlyMap<Id, MatchResult>,
  foods: ReadonlyMap<Id, Ingredient> = builtIn,
): PricePoint[] {
  return prices.flatMap((product) => {
    const match = matches.get(product.id);
    const { pack } = product;
    if (match?.status !== 'certain' || !pack) return [];
    return match.ingredientIds.flatMap((ingredientId) => {
      const food = foods.get(ingredientId);
      const grams = food && packGrams(food, pack, product.title);
      if (!grams) return [];
      return [
        {
          ingredientId,
          chain: product.chain,
          packGrams: pack.loose ? 1000 : grams,
          packCount: pack.loose ? 1 : product.packCount,
          loose: pack.loose,
          organic: match.organic,
          priceCents: pack.loose ? perKg(product.priceCents, grams) : product.priceCents,
          seenOn: product.seenOn,
          source: 'shop' as const,
          promo: false,
          titleKey: titleKey(product),
          ref: product.id,
        },
      ];
    });
  });
}

/** The offer price and the crossed-out price of every certain match. `known` holds the points already stored. */
export function pointsFromOffers(
  offers: Offer[],
  matches: ReadonlyMap<Id, MatchResult>,
  known: PricePoint[] = [],
  foods: ReadonlyMap<Id, Ingredient> = builtIn,
): PricePoint[] {
  const points: PricePoint[] = [];
  for (const offer of offers) {
    const match = matches.get(offer.id);
    if (match?.status !== 'certain' || !offer.pack) continue;
    for (const ingredientId of match.ingredientIds) {
      const food = foods.get(ingredientId);
      const grams = food && packGrams(food, offer.pack, offer.title);
      if (!grams) continue;
      const { loose } = offer.pack;
      const key = titleKey(offer);
      const point = (priceCents: number, source: PricePoint['source']): PricePoint => ({
        ingredientId,
        chain: offer.chain,
        packGrams: loose ? 1000 : grams,
        packCount: loose ? 1 : offer.packCount,
        loose,
        organic: match.organic,
        priceCents: loose ? perKg(priceCents, grams) : priceCents,
        seenOn: offer.validFrom,
        source,
        promo: source === 'leafletOffer',
        titleKey: key,
        ref: offer.id,
      });
      points.push(point(offer.priceCents, 'leafletOffer'));
      if (offer.usualCents === null) continue;
      const usual = point(offer.usualCents, 'leafletUsual');
      const last = known
        .filter(
          (p) =>
            p.source === 'leafletUsual' &&
            p.chain === usual.chain &&
            p.ingredientId === ingredientId &&
            p.titleKey === key &&
            p.packGrams === usual.packGrams,
        )
        .sort((a, b) => (a.seenOn < b.seenOn ? 1 : -1))[0];
      if (
        !last ||
        last.priceCents !== usual.priceCents ||
        diffDays(last.seenOn, usual.seenOn) > USUAL_AGAIN_DAYS
      ) {
        points.push(usual);
      }
    }
  }
  return points;
}

/**
 * The prices a person typed or confirmed. A price nobody touched is our own
 * estimate and makes none. `mixed`: lines of offer sets and single packs.
 */
export function pointsFromReceipt(receipt: Receipt, mixed: ReadonlySet<Id> = new Set()): PricePoint[] {
  if (receipt.state !== 'done') return [];
  return receipt.lines.flatMap((line) => {
    const { ingredientId, packGrams: grams } = line;
    if (line.kind !== 'item' || line.priceFrom === 'predicted' || mixed.has(line.id)) return [];
    if (!ingredientId || !grams) return [];
    const cents =
      line.cents +
      receipt.lines
        .filter((l) => l.kind === 'discount' && l.forLineId === line.id)
        .reduce((sum, l) => sum + l.cents, 0);
    if (cents <= 0) return [];
    return [
      {
        ingredientId,
        chain: receipt.chain,
        packGrams: line.loose ? 1000 : grams,
        packCount: line.loose ? 1 : line.packs,
        loose: line.loose,
        organic: isOrganic(line.titleKey),
        priceCents: line.loose ? perKg(cents, grams) : cents,
        seenOn: receipt.date,
        source: 'receipt' as const,
        promo: line.promo,
        titleKey: line.titleKey,
        ref: line.id,
      },
    ];
  });
}
