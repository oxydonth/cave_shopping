// Turns the optimiser's answer into what the screen says (WP-10, "Recommendation"). Screens never
// rank shops. Pure: `now` is passed in.
import type {
  Id,
  Offer,
  OptimiseInput,
  OptimiseResult,
  ShopComparison,
  ShopOption,
} from '../../domain/types.ts';
import { explainShop, type ShopReasons } from '../../optimiser/explain.ts';
import { freshness } from './freshness.ts';

/** Less than this is not worth a word. */
const WORTH_SAYING = 100;

export type Reason =
  /** `other`: the shop that costs about the same; `null` where nothing can be said of the two costs. */
  | { kind: 'betterKnown' | 'usual'; other: string | null }
  | { kind: 'nearlySame' | 'little'; other: string }
  | { kind: 'food'; cents: number; other: string }
  /** `dearerCents`: by so much the food of the recommended shop costs more all the same. */
  | { kind: 'spoil'; dearerCents: number }
  | { kind: 'taste' }
  /** Nothing but guessed prices speaks for the shop, or only everything taken together. */
  | { kind: 'guess' }
  /** The search was stopped: nothing can be said of the other shop. */
  | { kind: 'late' }
  | { kind: 'overall' };

/**
 * Why the first shop and not the runner-up: what really decided the ranking, at most two. `compared`
 * is what the optimiser says of the two food costs: no reason claims more than that.
 */
export function reasons(
  why: ShopReasons,
  choice: OptimiseResult['choice'],
  nearlySame: boolean,
  compared: ShopComparison,
  finished: boolean,
): Reason[] {
  const other = compared.chain;
  const same = compared.kind === 'same';
  if (choice !== 'price') return [{ kind: choice, other: same ? other : null }];
  if (nearlySame && same) return [{ kind: 'nearlySame', other }];
  // A stopped search may have found a far worse week there than there is: only a cheaper one says something.
  if (!finished && compared.kind !== 'cheaper') return [{ kind: 'late' }];
  const dearerCents = compared.kind === 'cheaper' ? -compared.foodCents : 0;
  const parts: [number, Reason | null][] = [
    [
      compared.foodCents,
      compared.kind === 'dearer' ? { kind: 'food', cents: compared.foodCents, other } : null,
    ],
    [why.spoilingCents, { kind: 'spoil', dearerCents }],
    [why.tasteCents, { kind: 'taste' }],
  ];
  const found = parts
    .filter(([cents]) => cents >= WORTH_SAYING)
    .sort(([a], [b]) => b - a)
    .flatMap(([, reason]) => (reason ? [reason] : []))
    .slice(0, 2);
  if (found.length) return found;
  if (same) return [{ kind: 'little', other }];
  return [{ kind: compared.kind === 'unsure' ? 'guess' : 'overall' }];
}

export interface UsedFood {
  ingredientId: Id;
  /** How much is at home is only known roughly. */
  ifEnough: boolean;
}

/** What a week takes from home, what has to be used first, first. */
export function usedFood(option: ShopOption): UsedFood[] {
  const found = new Map<Id, { useBy: string; ifEnough: boolean }>();
  for (const { ingredientId, useBy, rough } of option.meals.flatMap((meal) => meal.usesUp)) {
    const old = found.get(ingredientId);
    const day = useBy ?? '~';
    found.set(ingredientId, {
      useBy: old && old.useBy < day ? old.useBy : day,
      ifEnough: rough || !!old?.ifEnough,
    });
  }
  return [...found]
    .sort(([a, x], [b, y]) => (x.useBy === y.useBy ? (a < b ? -1 : 1) : x.useBy < y.useBy ? -1 : 1))
    .map(([ingredientId, { ifEnough }]) => ({ ingredientId, ifEnough }));
}

export interface UsedOffer {
  ingredientId: Id;
  offer: Offer;
}

/** The offers a week counts on, each once for each food: shown with the shop's own words. */
export function offersUsed(option: ShopOption, offers: readonly Offer[]): UsedOffer[] {
  const offerOf = new Map(offers.map((offer) => [offer.id, offer]));
  const found = new Map<string, UsedOffer>();
  for (const { ingredientId, buys } of option.lines)
    for (const { quote } of buys) {
      const offer = quote.offerId === undefined ? undefined : offerOf.get(quote.offerId);
      if (offer) found.set(`${ingredientId}|${offer.id}`, { ingredientId, offer });
    }
  return [...found.values()];
}

/** Dishes of one day and slot count once, also where each person has their own pot. */
function offerMeals({ plan, meals }: ShopOption): number {
  const offered = new Set(meals.filter((meal) => meal.offers.length > 0).map((meal) => meal.batchId));
  const found = plan.meals.filter((meal) => meal.kind === 'batch' && offered.has(meal.batchId ?? ''));
  return new Set(found.map((meal) => `${meal.date}|${meal.slot}`)).size;
}

/** From 1 to 99 where there is a part: "0%" or "100%" would say that it is none or all. */
function percent(part: number, whole: number): number {
  if (part <= 0 || whole <= 0) return 0;
  if (part >= whole) return 100;
  return Math.min(99, Math.max(1, Math.round((100 * part) / whole)));
}

export interface OtherShop {
  chain: string;
  /** As in `ShopComparison`; `late`: the search was stopped before it could be said. */
  kind: ShopComparison['kind'] | 'late';
  cents: number;
  about: boolean;
  usesUp: UsedFood[];
}

export type Second =
  { kind: 'pair'; option: ShopOption; savingCents: number } | { kind: 'late' | 'needsAll' | 'none' };

export interface RecommendationView {
  basis: OptimiseResult['basis'];
  trip: OptimiseResult['trip'];
  finished: boolean;
  /** `null`: no week can be shown. */
  best: {
    option: ShopOption;
    tillCents: number;
    about: boolean;
    estimatedPercent: number;
    offerMeals: number;
    usesUp: UsedFood[];
    /** Foods to look at before leaving: there may be enough. */
    confirm: Id[];
  } | null;
  reasons: Reason[];
  others: OtherShop[];
  second: Second | null;
  unchecked: string[];
  partial: { chain: string; couldBeCheaper: boolean }[];
  old: { chain: string; checkedAt: string }[];
  noWeek: string[];
}

/** One line for each other shop, from what the optimiser says of it and from nothing else. */
function otherShops(result: OptimiseResult, best: ShopOption): OtherShop[] {
  return result.others.map(({ chain, kind, foodCents }) => {
    const other = result.ranked.find((one) => one.chains.length === 1 && one.chains[0] === chain)!;
    return {
      chain,
      // Of a stopped search, `unsure` says nothing of the prices.
      kind: kind === 'unsure' && !result.finished ? 'late' : kind,
      cents: Math.abs(foodCents),
      about: best.estimatedCents > 0 || other.estimatedCents > 0,
      usesUp: usedFood(other),
    };
  });
}

export function toRecommendation(
  result: OptimiseResult,
  input: OptimiseInput,
  now: Date,
  explain: typeof explainShop = explainShop,
): RecommendationView {
  const { best, runnerUp, basis, trip, finished } = result;
  const isUsual = basis === 'usual';
  const offers = input.chains.map((chain) => ({
    chain,
    ...freshness(
      input.coverage.filter((row) => row.chain === chain),
      input.tripDay,
      now,
    ),
  }));
  const shop = best?.chains[0];
  // Without offers every price is a guess, and one shop cannot be told from another.
  const compares = !isUsual && !!best && shop !== undefined;

  let second: Second | null = null;
  if (best && shop !== undefined && input.chains.length > 1) {
    const { pair } = result;
    if (pair && pair.savingCents >= input.thresholdCents)
      second = { kind: 'pair', option: pair.option, savingCents: pair.savingCents };
    else if (!finished) second = { kind: 'late' };
    else if (isUsual || offers.some((one) => one.status !== 'complete')) second = { kind: 'needsAll' };
    else second = { kind: 'none' };
  }

  const runner = runnerUp?.chains.length === 1 ? runnerUp : undefined;
  const compared = result.others.find((one) => one.chain === runner?.chains[0]);
  const why =
    compares && runner && compared
      ? reasons(explain(input, best, runner), result.choice, result.nearlySame, compared, finished)
      : [];
  // "About the same as" a shop has said all there is of it: no second line says so again.
  const said = why.flatMap((one) => ('other' in one && one.kind !== 'food' ? [one.other] : []));
  return {
    basis,
    trip,
    finished,
    best: best && {
      option: best,
      tillCents: best.tillCents,
      about: best.estimatedCents > 0,
      estimatedPercent: percent(best.estimatedCents, best.tillCents),
      offerMeals: offerMeals(best),
      usesUp: usedFood(best),
      confirm: best.lines.filter((line) => line.confirm).map((line) => line.ingredientId),
    },
    reasons: why,
    others: isUsual
      ? []
      : [
          ...(compares ? otherShops(result, best).filter((one) => !said.includes(one.chain)) : []),
          ...result.notSearched.map((chain) => ({
            chain,
            kind: 'late' as const,
            cents: 0,
            about: false,
            usesUp: [],
          })),
        ],
    second,
    unchecked: isUsual ? input.chains : result.unchecked,
    partial: offers
      .filter((one) => one.status === 'partial')
      .map(({ chain }) => ({ chain, couldBeCheaper: result.couldBeCheaper.includes(chain) })),
    old: offers.flatMap(({ chain, old, checkedAt }) => (old ? [{ chain, checkedAt: checkedAt! }] : [])),
    noWeek: result.noWeek.map((one) => one.chain),
  };
}

/**
 * Everything of an input that comes from stored data: a result is out of date once this changes.
 * The id and the seed are the search's own, and what the person chose in the sheet is not data.
 */
export function inputKey(input: OptimiseInput): string {
  const own = { id: undefined, seed: undefined, keep: undefined };
  return JSON.stringify({
    ...input,
    ...own,
    recipes: input.recipes.size,
    ingredients: input.ingredients.size,
  });
}
