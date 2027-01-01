// What the accepted comparison means for the list (WP-10, "Accepting" and "Prices in the list"):
// which shop and packs a food gets, and what each row costs on the day. Pure.
import type {
  DateStr,
  Id,
  Ingredient,
  ListItem,
  Offer,
  OptimiseInput,
  PriceBook,
  PriceQuote,
  ShopOption,
  Write,
} from '../../domain/types.ts';
import { coverWithQuotes } from '../../optimiser/packs.ts';
import { titleKey } from '../../prices/match.ts';
import { rowId } from '../../sync/ids.ts';
import { packsOf } from '../model/deriveList.ts';
import { toPacks } from '../model/logic.ts';
import type { ShopChoice } from '../port.ts';

export interface Choice {
  chain: string;
  /** What the comparison said is needed, and the packs for it. */
  grams: number;
  packs: ListItem['packs'];
  /** What it may be bought with. */
  quotes: PriceQuote[];
}

/** One row of `accepted_weeks`. */
export interface Accepted {
  planId: Id;
  choices: Record<Id, Choice>;
  totals: {
    chains: string[];
    /** The shop with the larger total: it also gets what the comparison did not know of. */
    main: string | null;
    tillCents: number;
    foodCostCents: number;
    estimatedCents: number;
    basis: 'offers' | 'usual';
    tripDay: DateStr;
  };
  usual: { chain: string; tillCents: number } | null;
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** `null` for a row that cannot be read, such as one of a later version of the app. */
export function acceptedOf(row: {
  planId: Id;
  choices: unknown;
  totals: unknown;
  usual: unknown;
}): Accepted | null {
  const { planId, choices, totals, usual } = row;
  if (!isObject(choices) || !isObject(totals) || !Array.isArray((totals as Accepted['totals']).chains))
    return null;
  return {
    planId,
    choices: choices as Accepted['choices'],
    totals: totals as Accepted['totals'],
    usual: (usual ?? null) as Accepted['usual'],
  };
}

/** What is stored when a person takes an option. */
export function toAccepted(
  option: ShopOption,
  input: Pick<OptimiseInput, 'usualChain' | 'useUsualPrices' | 'tripDay' | 'shoppingDay'>,
  ranked: readonly ShopOption[],
): Accepted {
  const choices: Accepted['choices'] = {};
  const sums = new Map<string, number>();
  // A food bought in both shops keeps the larger part.
  for (const line of [...option.lines].sort((a, b) => b.cents - a.cents)) {
    sums.set(line.chain, (sums.get(line.chain) ?? 0) + line.cents);
    choices[line.ingredientId] ??= {
      chain: line.chain,
      grams: line.neededGrams,
      packs: line.packs,
      quotes: line.buys.map(({ quote }) => quote),
    };
  }
  const main = [...sums].sort(([, a], [, b]) => b - a)[0]?.[0] ?? option.chains[0] ?? null;
  const usual = ranked.find((one) => one.chains.length === 1 && one.chains[0] === input.usualChain);
  return {
    planId: option.plan.id,
    choices,
    totals: {
      chains: option.chains,
      main,
      tillCents: option.tillCents,
      foodCostCents: option.foodCostCents,
      estimatedCents: option.estimatedCents,
      basis: input.useUsualPrices ? 'usual' : 'offers',
      tripDay: input.tripDay ?? input.shoppingDay,
    },
    usual: usual ? { chain: input.usualChain!, tillCents: usual.tillCents } : null,
  };
}

/** Less than this is the same amount, as in the list itself. */
const NEARLY = 0.5;

/** An offer that is known and is, by now, not this food: somebody has said "Not this product". */
export function isDisowned(matches: PriceBook['matches'], offerId: Id, ingredientId: Id): boolean {
  const match = matches.get(offerId);
  return !!match && !(match.status === 'certain' && match.ingredientIds.includes(ingredientId));
}

/** Remembered for both phones: what this shop sells under this title is not one of our foods. */
export function neverThisProduct(offer: Offer, me: Id | null): Write {
  const fixed = { chain: offer.chain, titleKey: titleKey(offer) };
  return {
    table: 'match_decisions',
    id: rowId('match_decisions', fixed),
    patch: { ...fixed, ingredientIds: [], verdict: 'never', decidedBy: me, centsPerKg: null },
  };
}

/** The shop's own words for what it offers. */
export function productText({ title, brand, packText }: Pick<Offer, 'title' | 'brand' | 'packText'>) {
  const name = brand && !title.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${title}` : title;
  return packText ? `${name}, ${packText}` : name;
}

/**
 * Both phones read the same row, so they derive the same list. A food the comparison did not know of,
 * such as one of a swapped dish, gets its usual packs and the main shop; so does one whose offer
 * turned out to be another product.
 */
export function shopChoice(
  accepted: (planId: Id) => Accepted | null,
  ingredients: () => ReadonlyMap<Id, Ingredient>,
  disowned: (offerId: Id, ingredientId: Id) => boolean = () => false,
): ShopChoice {
  return (planId, ingredientId, grams) => {
    const week = accepted(planId);
    if (!week) return null;
    const choice = week.choices[ingredientId];
    const isWrong = choice?.quotes.some(
      ({ offerId }) => offerId !== undefined && disowned(offerId, ingredientId),
    );
    if (choice && !isWrong) {
      if (Math.abs(grams - choice.grams) < NEARLY) return { chain: choice.chain, packs: choice.packs };
      const cover = coverWithQuotes(choice.quotes, grams);
      if (cover) return { chain: choice.chain, packs: cover.packs };
    }
    const { main, tripDay } = week.totals;
    if (!main) return null;
    const need = { ingredientId, grams, firstUse: tripDay };
    const { items } = toPacks([need], () => null, { ingredients: ingredients(), shoppingDay: tripDay });
    return items[0] ? { chain: choice?.chain ?? main, packs: items[0].packs } : null;
  };
}

export interface PricedLine {
  itemId: Id;
  chain: string;
  cents: number;
  basis: PriceQuote['basis'];
  /** Part of the price is only estimated. */
  about: boolean;
  /** The offer the price comes from. */
  offerId: Id | null;
  /** What the offer asks for. */
  condition: Offer['condition'];
  /** Taken with an offer that does not count on that day any more. */
  ended: boolean;
  /** Taken with an offer that starts only then. */
  startsOn: DateStr | null;
  /** The offer does not say how much fat the food has. */
  fatUnknown: boolean;
}

/** Today once the shopping day has come or a row is ticked, before that the shopping day. */
export const priceDay = (shoppingDay: DateStr, rows: readonly ListItem[], today: DateStr): DateStr =>
  today >= shoppingDay || rows.some((row) => row.checked) ? today : shoppingDay;

/** The rows of one plan with their prices on `day`. A row without a known price is left out. */
export function priceLines(
  rows: readonly ListItem[],
  accepted: Accepted,
  book: Pick<PriceBook, 'quotes' | 'matches'>,
  offers: readonly Offer[],
  day: DateStr,
  cards: string[],
): PricedLine[] {
  const offerOf = new Map(offers.map((offer) => [offer.id, offer]));
  const runs = (offer: Offer | undefined) => !!offer && offer.validFrom <= day && day <= offer.validTo;
  return rows.flatMap((row): PricedLine[] => {
    const { ingredientId } = row;
    if (!ingredientId) return [];
    const choice = accepted.choices[ingredientId];
    const chain = row.chain ?? choice?.chain ?? accepted.totals.main;
    const packs = packsOf(row);
    const grams = packs.reduce((sum, pack) => sum + pack.grams * pack.count, 0);
    if (!chain || !(grams > 0)) return [];
    const taken = choice?.chain === chain ? choice.quotes : [];
    const offered = taken.filter((quote) => quote.offerId !== undefined);
    const dead = offered.filter((quote) => !runs(offerOf.get(quote.offerId!)));
    // An accepted offer counts only while it is there, runs on that day and is this food.
    const counts =
      offered.length > 0 &&
      dead.length === 0 &&
      !offered.some((quote) => isDisowned(book.matches, quote.offerId!, ingredientId));
    const quotes = counts ? taken : book.quotes(ingredientId, chain, day, cards);
    const sized = quotes.filter((quote) => quote.loose || packs.some((p) => p.grams === quote.packGrams));
    const cover = coverWithQuotes(sized.length ? sized : quotes, grams);
    if (!cover || cover.buys.length === 0) return [];
    const used = cover.buys.map(({ quote }) => quote);
    const offer = used.find((quote) => quote.offerId !== undefined);
    const startsOn =
      dead
        .map((quote) => offerOf.get(quote.offerId!)?.validFrom)
        .find((from): from is DateStr => from !== undefined && from > day) ?? null;
    return [
      {
        itemId: row.id,
        chain,
        cents: cover.cents,
        basis: offer ? 'offer' : used.some((q) => q.basis === 'estimate') ? 'estimate' : 'known',
        about: cover.estimatedCents > 0,
        offerId: offer?.offerId ?? null,
        condition: (offer && offerOf.get(offer.offerId!)?.condition) || 'none',
        ended: dead.length > 0 && startsOn === null,
        startsOn,
        fatUnknown: !!offer && !!book.matches.get(offer.offerId!)?.fatUnknown,
      },
    ];
  });
}
