// A till receipt: prepared from the list, typed, and turned into prices, budget
// numbers and stock. Pure: the screens give the ids and the day.
import { diffDays } from '../domain/dates.ts';
import type {
  DateStr,
  Id,
  Ingredient,
  ListItem,
  Lot,
  MatchResult,
  Move,
  Offer,
  PricePoint,
  Receipt,
  ReceiptLine,
  StockAction,
} from '../domain/types.ts';
import { pointsFromReceipt } from './observe.ts';
import { packGrams } from './units.ts';

const SHELF_PRICE_DAYS = 90;

/**
 * The lines of one trip's finished list rows with their expected prices, which
 * count as `predicted` until a person types or confirms them.
 */
export function draftReceipt(input: {
  id: Id;
  chain: string;
  date: DateStr;
  planId: Id | null;
  trip: number | null;
  rows: ListItem[];
  expected: (row: ListItem, pack: { grams: number; count: number }) => number | null;
  lineId: () => Id;
}): Receipt {
  const { rows, expected, lineId, ...head } = input;
  const lines = rows.flatMap((row) =>
    (row.checkedPacks ?? row.packs).map((pack): ReceiptLine => ({
      id: lineId(),
      kind: 'item',
      text: row.text,
      ingredientId: row.ingredientId,
      listItemId: row.id,
      forLineId: null,
      packs: pack.count,
      packGrams: pack.grams,
      loose: false,
      cents: expected(row, pack) ?? 0,
      priceFrom: 'predicted',
      titleKey: null,
      promo: false,
      usualCents: null,
      toStock: false, // "Done shopping" has added it
    })),
  );
  return { ...head, totalCents: 0, state: 'draft', slipKey: null, distinct: false, lines };
}

const sumOf = (lines: ReceiptLine[]) => lines.reduce((sum, line) => sum + line.cents, 0);

/** How the lines and the total differ; "Done" with a difference needs a confirmation. */
export function checkReceipt(r: Receipt): { linesCents: number; differenceCents: number } {
  const linesCents = sumOf(r.lines);
  return { linesCents, differenceCents: r.lines.length ? r.totalCents - linesCents : 0 };
}

/** For the budget: the three parts add up to the total. */
export function receiptSummary(r: Receipt): {
  foodCents: number;
  nonFoodCents: number;
  depositCents: number;
  itemised: boolean;
} {
  if (r.lines.length === 0)
    return { foodCents: r.totalCents, nonFoodCents: 0, depositCents: 0, itemised: false };
  const byId = new Map(r.lines.map((l) => [l.id, l]));
  const sums = { item: 0, nonFood: 0, deposit: 0 };
  let basket = 0;
  for (const line of r.lines) {
    if (line.kind !== 'discount') sums[line.kind] += line.cents;
    else {
      const of = line.forLineId === null ? undefined : byId.get(line.forLineId);
      if (of && of.kind !== 'discount') sums[of.kind] += line.cents;
      else basket += line.cents;
    }
  }
  // a discount on the whole basket is shared; the last cent goes to food
  const goods = sums.item + sums.nonFood;
  const forNonFood = goods === 0 ? 0 : Math.trunc((basket * sums.nonFood) / goods);
  const nonFoodCents = sums.nonFood + forNonFood;
  const depositCents = sums.deposit;
  // a confirmed difference between the lines and the total counts as food
  return {
    foodCents: r.totalCents - nonFoodCents - depositCents,
    nonFoodCents,
    depositCents,
    itemised: true,
  };
}

export const slipKeyOf = (r: Pick<Receipt, 'chain' | 'date' | 'totalCents'>): string =>
  `${r.chain}|${r.date}|${r.totalCents}`;

/**
 * Receipts of the same shop, day and total are one slip until somebody says
 * otherwise: only the one with more lines counts, then the lower id.
 */
export function countedReceipts(all: Receipt[]): { counted: Receipt[]; asked: [Id, Id][] } {
  const first = new Map<string, Receipt>();
  const counted: Receipt[] = [];
  const asked: [Id, Id][] = [];
  const ordered = [...all].sort((a, b) => b.lines.length - a.lines.length || a.id.localeCompare(b.id));
  for (const receipt of ordered) {
    const key = slipKeyOf(receipt);
    const same = first.get(key);
    if (same && !receipt.distinct && !same.distinct) asked.push([same.id, receipt.id]);
    else {
      if (!same || same.distinct) first.set(key, receipt);
      counted.push(receipt);
    }
  }
  return { counted, asked };
}

// ---------------------------------------------------------------- done

interface Known {
  offers: Offer[];
  matches: ReadonlyMap<Id, MatchResult>;
  points: PricePoint[];
  ingredients: ReadonlyMap<Id, Ingredient>;
}

/** What one pack, or for loose goods one kg, costs without the offer; `null` if unknown. */
function usualPrice(line: ReceiptLine, receipt: Receipt, offer: Offer | null, known: Known): number | null {
  const prices: number[] = [];
  if (offer && offer.usualCents !== null && offer.pack) {
    const grams = packGrams(known.ingredients.get(line.ingredientId!)!, offer.pack, offer.title);
    if (!offer.pack.loose) prices.push(offer.usualCents / offer.packCount);
    else if (grams) prices.push((offer.usualCents * 1000) / grams);
  }
  const seen = known.points
    .filter((p) => {
      const age = diffDays(p.seenOn, receipt.date);
      return (
        (p.source === 'receipt' || p.source === 'shelf') &&
        !p.promo &&
        p.chain === receipt.chain &&
        p.ingredientId === line.ingredientId &&
        p.loose === line.loose &&
        (line.loose || p.packGrams === line.packGrams) &&
        age >= 0 &&
        age <= SHELF_PRICE_DAYS
      );
    })
    .sort((a, b) => (a.seenOn < b.seenOn ? 1 : -1))[0];
  if (seen) prices.push(seen.priceCents / seen.packCount);
  return prices.length ? Math.min(...prices) : null;
}

/** The offer whose price this line shows, and whether single packs are mixed into whole offer sets. */
function offerOf(line: ReceiptLine, receipt: Receipt, known: Known): { offer: Offer; mixed: boolean } | null {
  const food = known.ingredients.get(line.ingredientId!);
  if (!food || !line.packGrams) return null;
  for (const offer of known.offers) {
    const match = known.matches.get(offer.id);
    if (offer.chain !== receipt.chain || !offer.pack || match?.status !== 'certain') continue;
    if (!match.ingredientIds.includes(food.id)) continue;
    if (receipt.date < offer.validFrom || receipt.date > offer.validTo) continue;
    const grams = packGrams(food, offer.pack, offer.title);
    if (!grams || offer.pack.loose !== line.loose) continue;
    if (line.loose) {
      if (Math.abs(line.cents - (offer.priceCents * line.packGrams) / grams) <= 1)
        return { offer, mixed: false };
      continue;
    }
    if (grams !== line.packGrams || line.packs < offer.packCount) continue;
    const rest = line.packs % offer.packCount;
    const sets = (line.packs - rest) / offer.packCount;
    if (rest === 0) {
      if (line.cents === offer.priceCents * sets) return { offer, mixed: false };
      continue;
    }
    const single = offer.usualCents === null ? null : offer.usualCents / offer.packCount;
    if (single !== null && line.cents === offer.priceCents * sets + Math.round(single * rest)) {
      return { offer, mixed: true };
    }
  }
  return null;
}

/**
 * "Done": marks the offer prices, keeps the usual price of each for the savings,
 * and gives the price points.
 */
export function finishReceipt(receipt: Receipt, known: Known): { receipt: Receipt; points: PricePoint[] } {
  const mixed = new Set<Id>();
  const lines = receipt.lines.map((line) => {
    if (line.kind !== 'item' || line.priceFrom === 'predicted' || !line.ingredientId) return line;
    const found = offerOf(line, receipt, known);
    const discounted = receipt.lines.some((l) => l.kind === 'discount' && l.forLineId === line.id);
    const promo = discounted || found !== null;
    if (found?.mixed) mixed.add(line.id);
    if (!promo) return { ...line, promo, usualCents: null };
    const price = usualPrice(line, receipt, found?.offer ?? null, known);
    const amount = line.loose ? (line.packGrams ?? 0) / 1000 : line.packs;
    const usualCents = price === null || !amount ? null : Math.floor(price * amount + 1e-9);
    return { ...line, promo, usualCents };
  });
  const done: Receipt = {
    ...receipt,
    state: 'done',
    slipKey: receipt.slipKey ?? slipKeyOf(receipt),
    lines,
  };
  return { receipt: done, points: pointsFromReceipt(done, mixed) };
}

// ---------------------------------------------------------------- stock

/** The same text gives the same id on every phone. FNV-1a, in the shape of a UUID. */
function idFrom(text: string): Id {
  let hex = '';
  for (const seed of ['a', 'b']) {
    let hash = 0xcbf29ce484222325n;
    for (const byte of new TextEncoder().encode(seed + text)) {
      hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
    }
    hex += hash.toString(16).padStart(16, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
}

const placeOf = (food: Ingredient) =>
  food.aisle === 'frozen'
    ? ('freezer' as const)
    : food.aisle === 'meat' || food.aisle === 'fish' || food.aisle === 'dairy'
      ? ('fridge' as const)
      : ('cupboard' as const);

/**
 * One lot per pack for the lines that no list row stands for. The `ref` comes from
 * the slip, so a slip saved twice or typed on both phones adds once. Lots and
 * moves are for the "Already added?" switch, which needs the stock package.
 */
export function stockFromReceipt(
  receipt: Receipt,
  lots: Lot[],
  moves: Move[],
  ingredients: ReadonlyMap<Id, Ingredient>,
): StockAction[] {
  const slip = receipt.distinct ? receipt.id : (receipt.slipKey ?? slipKeyOf(receipt));
  return receipt.lines.flatMap((line): StockAction[] => {
    const food = line.ingredientId ? ingredients.get(line.ingredientId) : undefined;
    const { packGrams: grams } = line;
    if (line.kind !== 'item' || !line.toStock || line.listItemId !== null || !food || !grams) return [];
    const action: StockAction = {
      do: 'enter',
      ingredientId: food.id,
      grams,
      packGrams: grams,
      rough: false,
      opened: false,
      place: placeOf(food),
      origin: 'bought',
      ref: idFrom(`${slip}|${food.id}|${grams}`),
      gotOn: receipt.date,
    };
    return Array.from({ length: line.loose ? 1 : Math.max(0, line.packs) }, () => ({ ...action }));
  });
}
