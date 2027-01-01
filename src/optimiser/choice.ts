// Which shop it is, once every shop has its week: what a lead is worth if prices are only estimated, and
// when a second shop pays. See docs/plans/WP-9.md, section 4.
import type { Id, OptimiseInput, OptimiseResult, ShopOption } from '../domain/types.ts';
import { SAME_SHARE } from './limits.ts';
import { bestFor, type Unit } from './packs.ts';
import type { World } from './world.ts';

export const byScore = (a: ShopOption, b: ShopOption): number =>
  a.scoreCents - b.scoreCents || (a.chains.join() < b.chains.join() ? -1 : 1);

/** Part of the till that is only estimated, from 0 to 1. */
export const shareOf = (option: ShopOption): number =>
  option.tillCents > 0 ? option.estimatedCents / option.tillCents : 0;

/** What the estimates may be wrong by between two options. An estimate that both share cancels out. */
export function priceError(a: ShopOption, b: ShopOption, priceMargin: number): number {
  const estimated = new Map<Id, number>();
  for (const [option, sign] of [
    [a, 1],
    [b, -1],
  ] as const)
    for (const line of option.lines)
      if (line.estimatedCents > 0)
        estimated.set(line.id, (estimated.get(line.id) ?? 0) + sign * line.estimatedCents);
  return priceMargin * Math.sqrt([...estimated.values()].reduce((sum, cents) => sum + cents * cents, 0));
}

/**
 * Cents that an option saves only because nobody knows the packs there: an estimate may come in sizes that
 * no shop is known to sell, and a small pack makes a small need cheap. Each such food is taken again in the
 * sizes that are known elsewhere, at the same price per gram.
 */
export function packGap({ quotesOf, foodOf }: World, option: ShopOption): number {
  let cents = 0;
  for (const { ingredientId, chain, buys, neededGrams } of option.lines) {
    const guessed = buys.filter(({ quote }) => quote.basis === 'estimate' && !quote.loose);
    if (guessed.length === 0) continue;
    const known = (quotesOf.get(ingredientId) ?? []).filter(
      (quote) => quote.basis === 'known' && quote.chain !== chain,
    );
    if (known.length === 0) continue;
    if (guessed.every(({ quote }) => known.some((one) => one.packGrams === quote.packGrams))) continue;
    const perGram = Math.min(
      ...guessed.map(({ quote }) => quote.priceCents / quote.packGrams / quote.packCount),
    );
    const { goods } = foodOf(ingredientId);
    const inSizes = (quotes: typeof known): number => {
      const units = quotes.map((quote): Unit => {
        const step = quote.loose ? 0 : quote.packGrams;
        return { quote, step, cents: perGram * (step || 1), perGram, pack: step, isEstimated: true };
      });
      return bestFor(units, goods, neededGrams)?.cost ?? Infinity;
    };
    const more = inSizes(known) - inSizes(guessed.map(({ quote }) => quote));
    if (more > 0 && more < Infinity) cents += more;
  }
  return cents;
}

type GapOf = (option: ShopOption) => number;
const noGap: GapOf = () => 0;

/** The shop with the lowest score, unless others are as good as far as anybody can know. */
export function chooseShop(
  options: readonly ShopOption[],
  { priceMargin, usualChain }: Pick<OptimiseInput, 'priceMargin' | 'usualChain'>,
  gapOf: GapOf = noGap,
): { option: ShopOption; choice: OptimiseResult['choice']; nearlySame: boolean } | null {
  const ranked = [...options].sort(byScore);
  const lowest = ranked[0];
  if (!lowest) return null;
  const gap = gapOf(lowest);
  const equal = ranked.filter(
    (option) =>
      option === lowest ||
      option.scoreCents - lowest.scoreCents <= gap + priceError(option, lowest, priceMargin),
  );
  const least = Math.min(...equal.map(shareOf));
  const known = equal.filter((option) => shareOf(option) <= least + SAME_SHARE);
  const usual = known.find((option) => option.chains[0] === usualChain);
  const option = usual ?? known[0]!;
  const choice = option === lowest ? 'price' : known.includes(lowest) ? 'usual' : 'betterKnown';
  return { option, choice, nearlySame: equal.length > 1 };
}

/** Two shops, only if the saving is worth a second trip and does not rest on estimates. */
export function pairOf(
  two: ShopOption,
  best: ShopOption,
  cheapest: ShopOption,
  { thresholdCents, priceMargin }: Pick<OptimiseInput, 'thresholdCents' | 'priceMargin'>,
  gapOf: GapOf = noGap,
): OptimiseResult['pair'] {
  if (new Set(two.lines.map((line) => line.chain)).size < 2) return null;
  const gap = gapOf(two);
  for (const single of [best, cheapest]) {
    const saving = single.foodCostCents - two.foodCostCents;
    if (single.coverage !== 'complete' || two.coverage !== 'complete') return null;
    if (saving < thresholdCents || single.scoreCents - two.scoreCents < thresholdCents) return null;
    if (saving - gap - priceError(two, single, priceMargin) <= 0) return null;
  }
  return {
    option: two,
    savingCents: best.foodCostCents - two.foodCostCents,
    errorCents: Math.round(gap + priceError(two, best, priceMargin)),
  };
}
