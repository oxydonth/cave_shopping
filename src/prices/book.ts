// What a pack of a food costs in a shop on a day: an offer, else what the shop
// was last seen to ask, else an estimate. Pure; a worker can build it.
import { diffDays } from '../domain/dates.ts';
import type {
  DateStr,
  Id,
  Ingredient,
  MatchContext,
  MatchResult,
  Offer,
  PriceBook,
  PriceBookInput,
  PricePoint,
  PriceQuote,
  Question,
  StarterPrice,
} from '../domain/types.ts';
import { lexicon as entries } from './lexicon/index.ts';
import { decisionKey, matchOffer, titleKey } from './match.ts';
import { perKg, pointsFromShop } from './observe.ts';
import { packGrams } from './units.ts';

/** How long a price seen in a shop counts as known. */
const KNOWN_DAYS = 180;
const KNOWN_DAYS_BY_AISLE: Partial<Record<Ingredient['aisle'], number>> = {
  produce: 42,
  meat: 90,
  fish: 90,
  dairy: 90,
};
const FORGOTTEN_DAYS = 365;
/** A price someone reported counts as the shop's for this long. */
const REPORTED_DAYS = 90;
/** Packs that differ by this share at most are the same size to a buyer. */
const SAME_SIZE = 0.05;
/** Below this many reports their price is worse than our own guess. */
const FEWEST_REPORTS = 3;
const LOOSE_GRAMS = 1000;
const lexicon = new Map(entries.map((e) => [e.id, e]));

const perGram = (q: { priceCents: number; packGrams: number; packCount: number }) =>
  q.priceCents / (q.packGrams * q.packCount);

const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

const group = <T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> => {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return map;
};

export function createPriceBook(input: PriceBookInput): PriceBook {
  const foods = new Map(input.ingredients.map((i) => [i.id, i]));
  const decisions = new Map(input.decisions);
  const starter = new Map<Id, StarterPrice>(input.starter.map((s) => [s.ingredientId, s]));
  const context: MatchContext = {
    decisions,
    brands: new Set(input.brands),
    typicalCentsPerKg: (id) => starter.get(id)?.centsPerKg ?? null,
    ingredients: foods,
    shared: new Map(input.shared),
  };
  const matches = new Map<Id, MatchResult>(input.offers.map((o) => [o.id, matchOffer(o, context)]));

  const offersOf = group(
    input.offers.flatMap((offer) => {
      const match = matches.get(offer.id)!;
      return match.status === 'certain' ? match.ingredientIds.map((id) => ({ id, offer, match })) : [];
    }),
    (e) => `${e.id}|${e.offer.chain}`,
  );

  // a price of a product that a person has since named otherwise is left out
  const holds = (p: PricePoint) => {
    if (p.titleKey === null) return true;
    const answer = decisions.get(decisionKey(p.chain, p.titleKey));
    return !answer || (answer.verdict === 'is' && answer.ingredientIds.includes(p.ingredientId));
  };
  const shopMatches = new Map<Id, MatchResult>(
    (input.shopPrices ?? []).map((p) => [p.id, matchOffer({ ...p, source: 'auto' }, context)]),
  );
  const points = [...input.points, ...pointsFromShop(input.shopPrices ?? [], shopMatches, foods)].filter(
    holds,
  );
  const pointsOf = group(points, (p) => p.ingredientId);
  const open = new Map(
    (input.open ?? []).filter((o) => o.count >= FEWEST_REPORTS).map((o) => [o.ingredientId, o]),
  );

  /** What others saw in this shop. */
  function reported(id: Id, chain: string, on: DateStr): PriceQuote | undefined {
    const food = open.get(id);
    const seen = food?.shops[chain];
    if (!seen || diffDays(seen.seenOn, on) > REPORTED_DAYS || seen.seenOn > input.today) return undefined;
    const { priceCents, packGrams: grams, loose, seenOn } = seen;
    return {
      ingredientId: id,
      chain,
      packGrams: grams,
      packCount: 1,
      loose,
      priceCents,
      basis: 'known',
      asOf: seenOn,
      source: 'reported',
      reports: food.count,
      organic: false,
    };
  }

  const notSold = input.notSold
    .filter(
      (n) =>
        !points.some(
          (p) =>
            p.source === 'receipt' &&
            p.chain === n.chain &&
            p.ingredientId === n.ingredientId &&
            p.seenOn > n.setOn,
        ),
    )
    .map(({ chain, ingredientId }) => ({ chain, ingredientId }));

  const starterByAisle = group([...starter.values()], (s) => foods.get(s.ingredientId)?.aisle ?? '');

  const knownDays = (id: Id) => {
    const aisle = foods.get(id)?.aisle;
    return (aisle && KNOWN_DAYS_BY_AISLE[aisle]) ?? KNOWN_DAYS;
  };

  /** The newest of each size; what was paid or stood on the shelf counts before a leaflet. */
  function newest(list: PricePoint[]): PricePoint[] {
    return [...group(list, (p) => `${p.packGrams}|${p.loose}|${p.organic}`).values()].map((same) => {
      const seen = same.filter((p) => p.source !== 'leafletUsual');
      return (seen.length ? seen : same).sort((a, b) => {
        if (a.seenOn !== b.seenOn) return a.seenOn < b.seenOn ? 1 : -1;
        // of one day, what the household saw itself counts before what the shop publishes
        return Number(a.source === 'shop') - Number(b.source === 'shop') || perGram(a) - perGram(b);
      })[0]!;
    });
  }

  function offerQuotes(id: Id, chain: string, on: DateStr, cards: string[]): PriceQuote[] {
    const food = foods.get(id);
    return (offersOf.get(`${id}|${chain}`) ?? []).flatMap(({ offer, match }) => {
      if (!food || !offer.pack || on < offer.validFrom || on > offer.validTo) return [];
      if (
        (offer.condition === 'card' || offer.condition === 'app') &&
        !cards.includes(`${chain}:${offer.condition}`)
      )
        return [];
      const grams = packGrams(food, offer.pack, offer.title);
      if (!grams) return [];
      const { loose } = offer.pack;
      return [
        {
          ingredientId: id,
          chain,
          packGrams: loose ? LOOSE_GRAMS : grams,
          packCount: loose ? 1 : offer.packCount,
          loose,
          priceCents: loose ? perKg(offer.priceCents, grams) : offer.priceCents,
          basis: 'offer' as const,
          asOf: offer.validFrom,
          organic: match.organic,
          offerId: offer.id,
        },
      ];
    });
  }

  const fromPoint = (p: PricePoint, basis: 'known' | 'estimate'): PriceQuote => ({
    ingredientId: p.ingredientId,
    chain: p.chain,
    packGrams: p.packGrams,
    packCount: 1,
    loose: p.loose,
    priceCents: Math.ceil(p.priceCents / p.packCount),
    basis,
    asOf: p.seenOn,
    source: p.source,
    organic: p.organic,
  });

  /**
   * What a shop that was never seen with the food is taken to ask: everything
   * ordinary of the middle one of the other shops, by their cheapest per gram,
   * and what is organic there and cheaper still. Of two middle ones the dearer,
   * so that no shop wins by what we do not know. Where shops publish their
   * range, only those count: what somebody paid is one size of it, and a shop
   * nobody has been to must not look dearer for that.
   */
  function middle(all_: PricePoint[]): PricePoint[] {
    const published = all_.filter((p) => p.source === 'shop');
    const list = published.length ? published : all_;
    const anyPlain = list.some((p) => !p.organic);
    const shops = [...group(list, (p) => p.chain).values()]
      .flatMap((of) => {
        const all = newest(of);
        const sizes = all.filter((p) => !anyPlain || !p.organic);
        return sizes.length ? [{ all, sizes, cheapest: Math.min(...sizes.map(perGram)) }] : [];
      })
      .sort((a, b) => a.cheapest - b.cheapest || a.sizes.length - b.sizes.length);
    const at = shops[shops.length >> 1];
    if (!at) return [];
    // of several that ask the same, the one we know the most sizes of
    const { all, sizes, cheapest } = shops.filter((s) => s.cheapest === at.cheapest).at(-1)!;
    return [...sizes, ...all.filter((p) => !sizes.includes(p) && perGram(p) < cheapest)];
  }

  /**
   * `base`, with what we know better laid over it. A known price takes the place
   * of one of practically the same size only where it is at least as good for a
   * buyer (no smaller and no dearer), or dearer per gram and so corrects it. A
   * price therefore never makes a shop dearer than it was without it. What it
   * says per gram is not carried over to other sizes: one pack tells nothing
   * about how the shop prices the others.
   */
  function overlay(base: PriceQuote[], tops: PriceQuote[]): PriceQuote[] {
    const amount = (q: PriceQuote) => q.packGrams * q.packCount;
    const replaces = (top: PriceQuote, q: PriceQuote) =>
      top.loose === q.loose &&
      top.organic === q.organic &&
      Math.abs(amount(top) - amount(q)) <= SAME_SIZE * amount(q) &&
      // a report is not taken back by what we saw before it
      !(q.source === 'reported' && q.basis === 'known' && top.basis !== 'known' && top.asOf < q.asOf) &&
      ((amount(top) >= amount(q) && top.priceCents <= q.priceCents) || perGram(top) > perGram(q));
    return [...base.filter((q) => !tops.some((top) => replaces(top, q))), ...tops];
  }

  /** What a shop is taken to ask that we know nothing of. */
  function guesses(id: Id, chain: string, elsewhere: PricePoint[]): PriceQuote[] {
    const food = foods.get(id);
    const others = middle(elsewhere);
    if (others.length) return others.map((p) => ({ ...fromPoint(p, 'estimate'), chain }));
    if (!food) return [];

    // what was really asked somewhere comes before our invented starting price
    const seen = open.get(id);
    const price = starter.get(id);
    const centsPerKg =
      seen?.centsPerKg ||
      price?.centsPerKg ||
      median((starterByAisle.get(food.aisle) ?? []).map((s) => s.centsPerKg));
    if (!centsPerKg) return [];
    const asOf = seen?.newest ?? price?.asOf ?? input.today;
    const loose = food.packs.length === 0 || lexicon.get(id)?.loose === true;
    const sizes = loose ? [LOOSE_GRAMS] : food.packs.map((p) => p.grams);
    return sizes.map((grams) => ({
      ingredientId: id,
      chain,
      packGrams: grams,
      packCount: 1,
      loose,
      priceCents: Math.max(1, Math.ceil((centsPerKg * grams) / 1000 - 1e-9)),
      basis: 'estimate' as const,
      asOf,
      ...(seen ? { source: 'reported' as const, reports: seen.count } : {}),
      organic: false,
    }));
  }

  /** Known prices, and only where there is none, an estimate. */
  function usualQuotes(id: Id, chain: string, on: DateStr): PriceQuote[] {
    // a receipt or shelf price of a day to come is a slip; a leaflet is printed ahead
    const ordinary = (pointsOf.get(id) ?? []).filter(
      (p) =>
        !p.promo &&
        diffDays(p.seenOn, on) <= FORGOTTEN_DAYS &&
        (p.source.startsWith('leaflet') || p.seenOn <= input.today),
    );
    const limit = knownDays(id);
    const fresh = (p: PricePoint) => diffDays(p.seenOn, on) <= limit;

    const here = ordinary.filter((p) => p.chain === chain);
    const known = newest(here.filter(fresh)).map((p) => fromPoint(p, 'known'));
    const report = reported(id, chain, on);
    const reports = report ? [report] : [];
    // what a shop publishes is its range, so no size of another shop is added to it
    if (here.some((p) => p.source === 'shop' && fresh(p))) return overlay(reports, known);
    const size = (q: PriceQuote) => `${q.packGrams}|${q.loose}|${q.organic}`;
    const have = new Set(known.map(size));
    const outdated = newest(here)
      .map((p) => fromPoint(p, 'estimate'))
      .filter((q) => !have.has(size(q)));
    const guessed = guesses(
      id,
      chain,
      ordinary.filter((p) => p.chain !== chain && fresh(p)),
    );
    return overlay(overlay(overlay(guessed, reports), outdated), known);
  }

  const cache = new Map<string, PriceQuote[]>();
  function quotes(ingredientId: Id, chain: string, on: DateStr, cards: string[]): PriceQuote[] {
    const key = `${ingredientId}|${chain}|${on}|${cards.join()}`;
    let found = cache.get(key);
    if (!found) {
      found = [...offerQuotes(ingredientId, chain, on, cards), ...usualQuotes(ingredientId, chain, on)].sort(
        (a, b) =>
          perGram(a) - perGram(b) ||
          a.packGrams * a.packCount - b.packGrams * b.packCount ||
          (a.offerId ?? '').localeCompare(b.offerId ?? ''),
      );
      // the callers share what is kept here, so nobody may change it
      for (const q of found) Object.freeze(q);
      cache.set(key, Object.freeze(found) as PriceQuote[]);
    }
    return found;
  }

  function saving(offer: Offer, id: Id): number | null {
    const food = foods.get(id);
    const grams = food && offer.pack ? packGrams(food, offer.pack, offer.title) : null;
    const usual = usualQuotes(id, offer.chain, input.today);
    if (!grams || !offer.pack || usual.length === 0) return null;
    // a loose price is for its amount, every other for all its packs
    const total = grams * (offer.pack.loose ? 1 : offer.packCount);
    const cheapest = Math.min(...usual.map(perGram));
    return Math.max(0, Math.round(cheapest * total - offer.priceCents));
  }

  return {
    matches,
    notSold,
    quotes,
    questions(ids) {
      const seen = new Set<string>();
      const found: Question[] = [];
      for (const offer of input.offers) {
        const match = matches.get(offer.id)!;
        const id = match.suggested.find((s) => ids.has(s));
        if (match.status !== 'ask' || !id || offer.validTo < input.today) continue;
        const key = titleKey(offer);
        if (seen.has(decisionKey(offer.chain, key))) continue;
        seen.add(decisionKey(offer.chain, key));
        found.push({
          offerId: offer.id,
          titleKey: key,
          suggested: match.suggested,
          reason: match.reason,
          savingCents: saving(offer, id),
        });
      }
      return found.sort((a, b) => (b.savingCents ?? -1) - (a.savingCents ?? -1));
    },
    history(ingredientId) {
      return [...(pointsOf.get(ingredientId) ?? [])].sort((a, b) => (a.seenOn < b.seenOn ? 1 : -1));
    },
    estimatedShare(lines) {
      let all = 0;
      let estimated = 0;
      for (const { quote, count } of lines) {
        all += quote.priceCents * count;
        if (quote.basis === 'estimate') estimated += quote.priceCents * count;
      }
      return all === 0 ? 0 : estimated / all;
    },
    gaps(ids, chain) {
      return ids.filter((id) => {
        const food = foods.get(id);
        const unreadable = (offersOf.get(`${id}|${chain}`) ?? []).some(
          ({ offer }) =>
            offer.validFrom <= input.today &&
            input.today <= offer.validTo &&
            (!offer.pack || !food || !packGrams(food, offer.pack, offer.title)),
        );
        return unreadable || quotes(id, chain, input.today, []).length === 0;
      });
    },
  };
}
