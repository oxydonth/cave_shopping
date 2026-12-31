// From grams to whole packs.
import { addDays } from '../domain/dates.ts';
import type { DateStr, Id, Ingredient, ListItem, Need, StockItem } from '../domain/types.ts';
import { getIngredient } from './nutrition.ts';
import { defaultPlace, isFrozenGoods } from './place.ts';

/** The pack sizes to choose from; null or none = the ingredient's usual packs. */
export type PacksFor = (ingredientId: Id) => readonly { grams: number }[] | null;
type Packs = ListItem['packs'];

/** The label WP2 gives goods that are sold by the piece or by weight. */
const LOOSE = 'lose';
/** Rounding errors must not buy another pack. */
const EPSILON = 1e-6;
/** Combinations that are looked at; the first ones use the largest packs. Real sizes need far fewer. */
const MOST_TRIES = 20_000;

/** Sold in any amount: it is one item in the stock, and opening means nothing. */
export const isLoose = (ingredient: Ingredient): boolean =>
  ingredient.packs.length === 0 || ingredient.packs[0]!.label === LOOSE;

export const packsTotal = (packs: Packs): number =>
  packs.reduce((sum, pack) => sum + pack.grams * pack.count, 0);

/** The packs that cover `grams` with the least weight, then with the fewest packs; largest first. */
export function choosePacks(grams: number, sizes: readonly { grams: number }[]): Packs {
  const sorted = [...new Set(sizes.map((size) => size.grams))]
    .filter((size) => size > 0)
    .sort((a, b) => b - a);
  if (grams <= EPSILON) return [];
  if (sorted.length === 0) return [{ grams: Math.ceil(grams - EPSILON), count: 1 }];

  const enough = (rest: number, size: number) => Math.max(0, Math.ceil((rest - EPSILON) / size));
  const counts = sorted.map(() => 0);
  let best: { total: number; packs: number; counts: number[] } | undefined;
  let tries = 0;
  const search = (at: number, rest: number, total: number, packs: number): void => {
    const size = sorted[at]!;
    const most = enough(rest, size);
    const least = at === sorted.length - 1 ? most : 0;
    for (let count = most; count >= least && (!best || tries < MOST_TRIES); count--) {
      tries++;
      counts[at] = count;
      const now = total + count * size;
      if (at < sorted.length - 1 && rest - count * size > EPSILON) {
        search(at + 1, rest - count * size, now, packs + count);
        continue;
      }
      for (let after = at + 1; after < sorted.length; after++) counts[after] = 0;
      const better =
        !best || now < best.total - EPSILON || (now < best.total + EPSILON && packs + count < best.packs);
      if (better) best = { total: now, packs: packs + count, counts: [...counts] };
    }
  };
  search(0, grams, 0, 0);
  return sorted
    .map((size, at) => ({ grams: size, count: best!.counts[at]! }))
    .filter((pack) => pack.count > 0);
}

/**
 * One row per need. Ids are stable per ingredient, not unique across weeks; the caller sets `chain`,
 * `weekPlanId` and its own ids. `text` stays empty, since the ingredient gives the name.
 */
export function toPacks(
  needs: Need[],
  packsFor: PacksFor,
  { ingredients, shoppingDay }: { ingredients: ReadonlyMap<Id, Ingredient>; shoppingDay: DateStr },
): { items: ListItem[]; leftovers: StockItem[] } {
  const items: ListItem[] = [];
  const leftovers: StockItem[] = [];
  for (const need of needs) {
    if (need.grams <= EPSILON) continue;
    const ingredient = getIngredient(ingredients, need.ingredientId);
    const special = packsFor(need.ingredientId);
    const packs = choosePacks(need.grams, special?.length ? special : ingredient.packs);
    const list = need.refill ? 'stockUp' : 'week';
    const id = `${list}:${need.ingredientId}`;
    items.push({
      id,
      ingredientId: need.ingredientId,
      text: '',
      packs,
      chain: null,
      list,
      checked: false,
      checkedPacks: null,
      finished: null,
      part: 1,
      neededGrams: need.grams,
      source: 'plan',
      weekPlanId: null,
    });

    // A refill is not used this week, so all of it is left.
    const surplus = packsTotal(packs) - (need.refill ? 0 : (need.usedGrams ?? need.grams));
    if (surplus <= EPSILON) continue;
    const opened = !need.refill && !isLoose(ingredient);
    const closedUntil = addDays(shoppingDay, ingredient.keepsDays.closed);
    const openedUntil = addDays(need.firstUse, ingredient.keepsDays.opened);
    leftovers.push({
      id: `${id}:left`,
      ingredientId: need.ingredientId,
      grams: surplus,
      opened,
      useBy: opened && !isFrozenGoods(ingredient) && openedUntil < closedUntil ? openedUntil : closedUntil,
      place: defaultPlace(ingredient, opened),
      level: 'exact',
    });
  }
  return { items, leftovers };
}
