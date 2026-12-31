// The month's food spending (WP-13, section 5), shown without flattering it.
//
// Counting receipts, splitting one and comparing it with its prediction belong to
// WP8 and WP10, which do not exist yet. `monthViewWith` takes those three as
// `rules`; step 2 adds `monthView(input)`, which passes the real ones.
import type { DateStr, Id, Receipt, ReceiptLine, TripPrediction } from '../domain/types.ts';

export interface Trip {
  planId: Id;
  chain: string;
  trip: number;
  on: DateStr;
  prediction: TripPrediction | null;
  planned: Record<Id, number>; // list item to packs, or grams if loose
  receiptIds: Id[];
  nothingBought: boolean;
}
export interface MonthInput {
  month: string; // YYYY-MM
  today: DateStr;
  budgetCents: number | null;
  receipts: Receipt[]; // all, drafts too
  trips: Trip[];
}
export interface MonthView {
  spentCents: number;
  unsplitCents: number; // part of spentCents that is not itemised
  depositCents: number;
  nonFoodCents: number;
  leftCents: number | null;
  atLeast: boolean;
  missing: { trips: number; drafts: number; predictedCents: number; unknown: number };
  doubles: [Id, Id][];
  compared: { trips: number; plannedCents: number; paidCents: number; notComparable: number };
  savings: { cents: number; items: number; withoutUsual: number };
}
export interface BudgetRules {
  countedReceipts(all: Receipt[]): { counted: Receipt[]; asked: [Id, Id][] }; // WP8
  receiptSummary(r: Receipt): {
    foodCents: number;
    nonFoodCents: number;
    depositCents: number;
    itemised: boolean;
  }; // WP8
  compare(
    prediction: TripPrediction,
    receipts: Receipt[],
  ): { plannedCents: number; paidCents: number } | null; // WP10; null: not measurable
}

function receiptsOf(trip: Trip, receipts: readonly Receipt[]): Receipt[] {
  return receipts.filter(
    (r) =>
      trip.receiptIds.includes(r.id) ||
      (r.planId === trip.planId && r.chain === trip.chain && r.trip === trip.trip),
  );
}

const predictedCents = (p: TripPrediction) =>
  p.lines.reduce((sum, l) => sum + l.packs.reduce((s, pack) => s + pack.count * pack.cents, 0), 0);

const units = (line: ReceiptLine) => (line.loose ? (line.packGrams ?? 0) : line.packs);

/**
 * What offers saved against the same shop's usual price, on the receipts of the
 * month. Only what was planned counts, over all slips of the trip; anything
 * bought at another price fills the planned amount first.
 */
function savingsOf(input: MonthInput, counted: readonly Receipt[]): MonthView['savings'] {
  let cents = 0;
  let items = 0;
  let withoutUsual = 0;
  for (const trip of input.trips) {
    const slips = receiptsOf(trip, counted).filter((r) => r.state === 'done');
    const lines = slips.flatMap((r) =>
      r.lines.filter((l) => l.kind === 'item').map((line) => ({ line, receipt: r })),
    );
    const listItems = new Set(lines.flatMap(({ line }) => line.listItemId ?? []));
    for (const id of listItems) {
      const planned = Object.hasOwn(trip.planned, id) ? trip.planned[id]! : 0;
      const bought = lines.filter(({ line }) => line.listItemId === id);
      const offers = bought.filter(({ line }) => line.promo);
      const onOffer = offers.reduce((sum, { line }) => sum + units(line), 0);
      const other = bought.filter(({ line }) => !line.promo).reduce((sum, { line }) => sum + units(line), 0);
      const share = onOffer > 0 ? Math.min(1, Math.max(0, planned - other) / onOffer) : 0;
      const here = offers.filter(({ receipt }) => receipt.date.startsWith(input.month));
      if (!share || !here.length) continue;
      const known = here.filter(({ line }) => line.usualCents !== null);
      if (known.length < here.length) withoutUsual++;
      if (!known.length) continue;
      let saved = 0;
      for (const { line, receipt } of known) {
        const discounts = receipt.lines
          .filter((d) => d.kind === 'discount' && d.forLineId === line.id)
          .reduce((sum, d) => sum + d.cents, 0);
        saved += line.usualCents! - (line.cents + discounts);
      }
      cents += Math.round(saved * share);
      items++;
    }
  }
  return { cents, items, withoutUsual };
}

export function monthViewWith(input: MonthInput, rules: BudgetRules): MonthView {
  const inMonth = (date: DateStr) => date.startsWith(input.month);
  const { counted, asked } = rules.countedReceipts(input.receipts);

  let spentCents = 0;
  let unsplitCents = 0;
  let depositCents = 0;
  let nonFoodCents = 0;
  for (const r of counted) {
    if (r.state !== 'done' || !inMonth(r.date)) continue;
    const sum = rules.receiptSummary(r);
    spentCents += sum.foodCents;
    depositCents += sum.depositCents;
    nonFoodCents += sum.nonFoodCents;
    if (!sum.itemised) unsplitCents += sum.foodCents;
  }

  const missing = { trips: 0, drafts: 0, predictedCents: 0, unknown: 0 };
  const compared = { trips: 0, plannedCents: 0, paidCents: 0, notComparable: 0 };
  const draftsWithTrip = new Set<Id>();
  // beside a finished slip: what the draft will add is not known
  const extraDrafts = new Set<Id>();
  for (const trip of input.trips) {
    if (!inMonth(trip.on)) continue;
    const all = receiptsOf(trip, input.receipts);
    const drafts = all.filter((r) => r.state === 'draft');
    const done = all.filter((r) => r.state === 'done');
    for (const d of drafts) {
      draftsWithTrip.add(d.id);
      if (done.length) extraDrafts.add(d.id);
    }
    // A draft is a missing receipt, even if someone said "Nothing bought".
    if (!done.length && !drafts.length && trip.nothingBought) continue;
    if (!done.length) {
      if (!drafts.length) missing.trips++;
      if (trip.prediction) missing.predictedCents += predictedCents(trip.prediction);
      else missing.unknown++;
    }
    if (!all.length) continue;
    const slips = receiptsOf(trip, counted).filter((r) => r.state === 'done');
    const result =
      trip.prediction && !drafts.length && slips.length && slips.every((r) => r.lines.length)
        ? rules.compare(trip.prediction, slips)
        : null;
    if (result) {
      compared.trips++;
      compared.plannedCents += result.plannedCents;
      compared.paidCents += result.paidCents;
    } else compared.notComparable++;
  }
  for (const r of input.receipts) {
    const linked = draftsWithTrip.has(r.id);
    // A draft of this month's trip counts here, whatever date was typed so far.
    if (r.state !== 'draft' || !(linked || inMonth(r.date))) continue;
    missing.drafts++;
    if (!linked || extraDrafts.has(r.id)) missing.unknown++;
  }

  const atLeast = missing.trips + missing.drafts > 0;
  const month = new Set(input.receipts.filter((r) => inMonth(r.date)).map((r) => r.id));
  return {
    spentCents,
    unsplitCents,
    depositCents,
    nonFoodCents,
    leftCents: atLeast || input.budgetCents === null ? null : input.budgetCents - spentCents,
    atLeast,
    missing,
    doubles: asked.filter(([a, b]) => month.has(a) || month.has(b)),
    compared,
    savings: savingsOf(input, counted),
  };
}
