// Which shop it is, once every shop has its week: what a lead is worth if prices are only estimated, and
// when a second shop pays. See docs/plans/WP-9.md, section 4.
import type {
  Id,
  OptimiseInput,
  OptimiseResult,
  PriceQuote,
  ShopComparison,
  ShopOption,
} from '../domain/types.ts';
import { ABOUT_THE_SAME, SAME_SHARE, WORTH_SAYING } from './limits.ts';
import { bestFor, unitsOf } from './packs.ts';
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
 * Cents by which an option would be dearer if its guessed prices were what the other one asks on an ordinary
 * day; less than 0 if the guesses are the dearer ones. Where the other shop does not sell a food, the
 * prices that are known anywhere else count.
 */
function dearerAt({ quotesOf, foodOf, isEstimated }: World, option: ShopOption, other: ShopOption): number {
  let cents = 0;
  for (const { ingredientId, chain, buys, neededGrams } of option.lines) {
    if (buys.every(({ quote }) => quote.basis !== 'estimate')) continue;
    const all = (quotesOf.get(ingredientId) ?? []).filter((quote) => quote.basis !== 'offer');
    const there = all.filter((quote) => other.chains.includes(quote.chain));
    const instead =
      there.length > 0 ? there : all.filter((quote) => quote.basis === 'known' && quote.chain !== chain);
    if (instead.length === 0) continue;
    const { goods, ingredient } = foodOf(ingredientId);
    const costOf = (quotes: readonly PriceQuote[]): number =>
      bestFor(unitsOf(quotes, ingredient, isEstimated), goods, neededGrams)?.cost ?? Infinity;
    const here = (quotesOf.get(ingredientId) ?? []).filter((quote) => quote.chain === chain);
    const more = costOf([...here.filter((quote) => quote.basis !== 'estimate'), ...instead]) - costOf(here);
    if (Number.isFinite(more)) cents += more;
  }
  return cents;
}

/**
 * Cents of an option's lead over another that rest on guessed prices. All guesses of a shop may be wrong
 * the same way, as it may be a dear one: no margin for each food catches that.
 */
export const guessedLead = (world: World, option: ShopOption, other: ShopOption): number =>
  Math.max(0, dearerAt(world, option, other) - dearerAt(world, other, option));

/** What of the lead of the first option over the second one rests on guesses. */
type GuessOf = (option: ShopOption, other: ShopOption) => number;
const noGuess: GuessOf = () => 0;

type Rules = Pick<OptimiseInput, 'priceMargin'>;

/** What may be wrong with the lead of the first option over the second one, in whole cents. */
export const doubtOf = (
  option: ShopOption,
  other: ShopOption,
  { priceMargin }: Rules,
  guessOf: GuessOf = noGuess,
): { guessedCents: number; errorCents: number } => ({
  guessedCents: Math.round(guessOf(option, other)),
  errorCents: Math.round(priceError(option, other, priceMargin)),
});

/** Whether the first option is better than the second one even if the prices are wrong by all of that. */
export function isSurelyBetter(
  option: ShopOption,
  other: ShopOption,
  rules: Rules,
  guessOf: GuessOf = noGuess,
): boolean {
  const lead = other.scoreCents - option.scoreCents;
  if (lead <= 0) return false;
  const { guessedCents, errorCents } = doubtOf(option, other, rules, guessOf);
  return lead > guessedCents + errorCents;
}

/**
 * What can be said of another shop beside the recommended one: of the money for food, and with the same doubts
 * as in `explainShop`. Each statement holds also if the guessed prices are wrong by all of that.
 */
export function compareFood(
  best: ShopOption,
  other: ShopOption,
  rules: Rules,
  guessOf: GuessOf = noGuess,
): ShopComparison {
  const foodCents = other.foodCostCents - best.foodCostCents;
  const apart = Math.abs(foodCents);
  const doubt = (one: ShopOption, two: ShopOption): number => {
    const { guessedCents, errorCents } = doubtOf(one, two, rules, guessOf);
    return guessedCents + errorCents;
  };
  const [cheap, dear] = foodCents >= 0 ? [best, other] : [other, best];
  const kindOf = (): ShopComparison['kind'] => {
    // Where every price is a guess, nothing is known about either.
    if ([best, other].every((one) => shareOf(one) >= 1)) return 'unsure';
    if (apart >= WORTH_SAYING && apart > doubt(cheap, dear)) return foodCents > 0 ? 'dearer' : 'cheaper';
    return apart + Math.max(doubt(cheap, dear), doubt(dear, cheap)) <= ABOUT_THE_SAME ? 'same' : 'unsure';
  };
  return { chain: other.chains[0]!, kind: kindOf(), foodCents };
}

/**
 * The rule: of the shops that are not surely dearer than any other, those whose prices are known about as well
 * as the best known one's come into question, and of these the usual shop wins, else the one with the lowest
 * score.
 */
export function chooseShop(
  options: readonly ShopOption[],
  rules: Pick<OptimiseInput, 'priceMargin' | 'usualChain'>,
  guessOf: GuessOf = noGuess,
): { option: ShopOption; choice: OptimiseResult['choice'] } | null {
  const ranked = [...options].sort(byScore);
  const lowest = ranked[0];
  if (!lowest) return null;
  // Than any other, not only than the lowest: that one may be a guess that cannot even beat the dearest.
  const open = ranked.filter(
    (option) => !ranked.some((other) => isSurelyBetter(other, option, rules, guessOf)),
  );
  const least = Math.min(...open.map(shareOf));
  const known = open.filter((option) => shareOf(option) <= least + SAME_SHARE);
  const option = known.find(({ chains }) => chains[0] === rules.usualChain) ?? known[0]!;
  const choice = option === lowest ? 'price' : known[0] === lowest ? 'usual' : 'betterKnown';
  return { option, choice };
}

/** Two shops, only if the saving is worth a second trip and does not rest on estimates. */
export function pairOf(
  two: ShopOption,
  best: ShopOption,
  cheapest: ShopOption,
  { thresholdCents, priceMargin }: Pick<OptimiseInput, 'thresholdCents' | 'priceMargin'>,
  guessOf: GuessOf = noGuess,
): OptimiseResult['pair'] {
  if (new Set(two.lines.map((line) => line.chain)).size < 2) return null;
  const errorOf = (single: ShopOption): number => guessOf(two, single) + priceError(two, single, priceMargin);
  for (const single of [best, cheapest]) {
    const saving = single.foodCostCents - two.foodCostCents;
    if (single.coverage !== 'complete' || two.coverage !== 'complete') return null;
    if (saving < thresholdCents || single.scoreCents - two.scoreCents < thresholdCents) return null;
    if (saving - errorOf(single) <= 0) return null;
  }
  return {
    option: two,
    savingCents: best.foodCostCents - two.foodCostCents,
    errorCents: Math.round(errorOf(best)),
  };
}
