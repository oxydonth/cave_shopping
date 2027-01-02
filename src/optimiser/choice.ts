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
import { ABOUT_THE_SAME, MOST_GUESSED, SAME_SHARE, WORTH_SAYING } from './limits.ts';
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

/** The same without what rests on guesses of the other shop, where those are the dearer ones. */
export const ownGuessedLead = (world: World, option: ShopOption, other: ShopOption): number =>
  Math.max(0, dearerAt(world, option, other) - Math.max(0, dearerAt(world, other, option)));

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

/** Whether a shop is surely cheaper: in the score, or with a better one also in the money for food alone. */
const isOut = (option: ShopOption, other: ShopOption, rules: Rules, guessOf: GuessOf): boolean =>
  isSurelyBetter(other, option, rules, guessOf) ||
  (other.scoreCents < option.scoreCents && compareFood(option, other, rules, guessOf).kind === 'cheaper');

/**
 * The rule: a shop is out if any other is surely cheaper; of the rest the usual shop wins, unless most of its
 * prices are guessed and another shop has a real lead; else the one with the lowest score among those whose
 * prices are known about as well as the best known one's.
 *
 * Here is the line: while at most half of its till is guessed, the usual shop has the benefit of every doubt.
 * Beyond that its own guesses, if they are dearer than what the other shop asks, excuse no more than the error
 * of the single prices once again. So offers that are worth more than the error beat it in any case.
 */
export function chooseShop(
  options: readonly ShopOption[],
  rules: Pick<OptimiseInput, 'priceMargin' | 'usualChain'>,
  guessOf: GuessOf = noGuess,
  ownGuessOf: GuessOf = guessOf,
): { option: ShopOption; choice: OptimiseResult['choice'] } | null {
  const ranked = [...options].sort(byScore);
  const lowest = ranked[0];
  if (!lowest) return null;
  // Than any other, not only than the lowest: that one may be a guess that cannot even beat the dearest.
  const open = ranked.filter((option) => !ranked.some((other) => isOut(option, other, rules, guessOf)));
  const least = Math.min(...open.map(shareOf));
  const known = open.find((option) => shareOf(option) <= least + SAME_SHARE)!;
  const usual = open.find(({ chains }) => chains[0] === rules.usualChain);
  const hasRealLead = (other: ShopOption, option: ShopOption): boolean => {
    const { guessedCents, errorCents } = doubtOf(other, option, rules, guessOf);
    const own = Math.round(ownGuessOf(other, option));
    return option.scoreCents - other.scoreCents > errorCents + Math.min(guessedCents, own + errorCents);
  };
  const mayWin = (option: ShopOption): boolean =>
    shareOf(option) <= MOST_GUESSED || !ranked.some((other) => hasRealLead(other, option));
  if (usual && mayWin(usual))
    return { option: usual, choice: usual === lowest && usual === known ? 'price' : 'usual' };
  return { option: known, choice: known === lowest ? 'price' : 'betterKnown' };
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
