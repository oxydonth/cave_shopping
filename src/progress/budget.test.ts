// privacy: sample-data
// Invented receipts. The three functions of WP8 and WP10 are replaced by small
// stand-ins that follow their plans as far as the budget needs.
import { describe, expect, it } from 'vitest';
import type { Receipt, ReceiptLine, TripPrediction } from '../domain/types.ts';
import { monthViewWith } from './budget.ts';
import type { BudgetRules, MonthInput, Trip } from './budget.ts';

const rules: BudgetRules = {
  countedReceipts: (all) => {
    const counted = all.filter((r) => r.id !== 'double');
    const twin = all.find((r) => r.id === 'double');
    return { counted, asked: twin ? [[all[0]!.id, twin.id]] : [] };
  },
  receiptSummary: (r) => {
    const sum = (kind: ReceiptLine['kind']) =>
      r.lines.filter((l) => l.kind === kind).reduce((s, l) => s + l.cents, 0);
    const nonFoodCents = sum('nonFood');
    const depositCents = sum('deposit');
    return {
      nonFoodCents,
      depositCents,
      foodCents: r.totalCents - nonFoodCents - depositCents,
      itemised: r.lines.length > 0,
    };
  },
  compare: (p, receipts) => ({
    plannedCents: p.lines.length * 100,
    paidCents: receipts.reduce((s, r) => s + r.totalCents, 0),
  }),
};

let next = 0;
const line = (over: Partial<ReceiptLine> = {}): ReceiptLine => ({
  id: `l${next++}`,
  kind: 'item',
  text: 'oats',
  ingredientId: null,
  listItemId: null,
  forLineId: null,
  packs: 1,
  packGrams: null,
  loose: false,
  cents: 100,
  priceFrom: 'typed',
  titleKey: null,
  promo: false,
  usualCents: null,
  toStock: false,
  ...over,
});
const receipt = (id: string, over: Partial<Receipt> = {}): Receipt => {
  const lines = over.lines ?? [line({ cents: 1100 })];
  return {
    id,
    chain: 'a',
    date: '2031-03-10',
    totalCents: lines.reduce((s, l) => s + l.cents, 0),
    planId: 'plan',
    trip: 1,
    state: 'done',
    slipKey: null,
    distinct: false,
    ...over,
    lines,
  };
};
const prediction: TripPrediction = {
  id: 'pred',
  planId: 'plan',
  chain: 'a',
  trip: 1,
  lines: [
    {
      listItemId: 'i1',
      ingredientId: 'oats',
      loose: false,
      basis: 'known',
      packs: [{ grams: 500, count: 2, cents: 150 }],
    },
  ],
  frozenAt: '2031-03-09T10:00:00Z',
};
const trip = (over: Partial<Trip> = {}): Trip => ({
  planId: 'plan',
  chain: 'a',
  trip: 1,
  on: '2031-03-10',
  prediction,
  planned: {},
  receiptIds: [],
  nothingBought: false,
  ...over,
});
const view = (over: Partial<MonthInput> = {}) =>
  monthViewWith(
    { month: '2031-03', today: '2031-03-20', budgetCents: 40000, receipts: [], trips: [], ...over },
    rules,
  );

describe('monthView', () => {
  it('shows spending, deposit and non-food apart, and what is left', () => {
    const lines = [
      line({ cents: 1100 }),
      line({ kind: 'deposit', cents: -50 }),
      line({ kind: 'nonFood', cents: 300 }),
    ];
    const result = view({ receipts: [receipt('r', { lines })], trips: [trip()] });
    expect(result).toMatchObject({
      spentCents: 1100,
      depositCents: -50,
      nonFoodCents: 300,
      leftCents: 38900,
      atLeast: false,
    });
    expect(view({ budgetCents: null }).leftCents).toBeNull();
    expect(view({ budgetCents: 500, receipts: [receipt('r')] }).leftCents).toBe(-600);
  });

  it('counts a total without lines as food that is not itemised', () => {
    const result = view({ receipts: [receipt('r', { lines: [], totalCents: 5000 })] });
    expect(result).toMatchObject({ spentCents: 5000, unsplitCents: 5000 });
  });

  it('keeps to the month', () => {
    const receipts = ['2031-02-28', '2031-03-01', '2031-03-31', '2031-04-01'].map((date, i) =>
      receipt(`r${i}`, { date, planId: null, trip: null }),
    );
    expect(view({ receipts }).spentCents).toBe(2200);
    expect(view({ trips: [trip({ on: '2031-04-01' })] }).atLeast).toBe(false);
  });

  it('says "at least" from "Done shopping" until the receipt is done', () => {
    const open = view({ trips: [trip()] });
    expect(open).toMatchObject({ atLeast: true, leftCents: null });
    expect(open.missing).toEqual({ trips: 1, drafts: 0, predictedCents: 300, unknown: 0 });
    const draft = view({ trips: [trip()], receipts: [receipt('r', { state: 'draft' })] });
    expect(draft).toMatchObject({ atLeast: true, leftCents: null, spentCents: 0 });
    expect(draft.missing).toEqual({ trips: 0, drafts: 1, predictedCents: 300, unknown: 0 });
    expect(view({ trips: [trip()], receipts: [receipt('r')] }).atLeast).toBe(false);
    expect(view({ trips: [trip({ nothingBought: true })] }).atLeast).toBe(false);
  });

  it('does not put a figure on a draft beside a finished slip', () => {
    const result = view({ trips: [trip()], receipts: [receipt('a'), receipt('b', { state: 'draft' })] });
    expect(result.missing).toEqual({ trips: 0, drafts: 1, predictedCents: 0, unknown: 1 });
  });

  it('counts every draft, and what has no prediction as unknown', () => {
    const receipts = [receipt('r', { state: 'draft', planId: null, trip: null })];
    const result = view({ receipts, trips: [trip({ prediction: null })] });
    expect(result.missing).toEqual({ trips: 1, drafts: 1, predictedCents: 0, unknown: 2 });
  });

  it('keeps two trips to one shop apart, and joins two slips of one trip', () => {
    const trips = [trip(), trip({ trip: 2 })];
    const one = view({ trips, receipts: [receipt('r')] });
    expect(one.missing.trips).toBe(1);
    const slips = view({ trips: [trip()], receipts: [receipt('a'), receipt('b')] });
    const single = view({ trips: [trip()], receipts: [receipt('a', { lines: [line({ cents: 2200 })] })] });
    expect(slips).toEqual(single);
    expect(slips.compared).toEqual({ trips: 1, plannedCents: 100, paidCents: 2200, notComparable: 0 });
  });

  it('does not compare a trip with a draft, a total only or no prediction', () => {
    for (const [receipts, over] of [
      [[receipt('a'), receipt('b', { state: 'draft' })], {}],
      [[receipt('a', { lines: [], totalCents: 5 })], {}],
      [[receipt('a')], { prediction: null }],
    ] as const) {
      const result = view({ trips: [trip(over)], receipts: [...receipts] });
      expect(result.compared).toMatchObject({ trips: 0, notComparable: 1 });
    }
  });

  it('counts a double slip once and asks about it', () => {
    const result = view({ receipts: [receipt('r'), receipt('double')] });
    expect(result.spentCents).toBe(1100);
    expect(result.doubles).toEqual([['r', 'double']]);
  });
});

describe('savings', () => {
  const offer = (over: Partial<ReceiptLine> = {}) =>
    line({ listItemId: 'i1', promo: true, cents: 250, packs: 2, usualCents: 358, ...over });
  const savings = (lines: ReceiptLine[], planned = { i1: 2 }, more: Receipt[] = []) =>
    view({ trips: [trip({ planned })], receipts: [receipt('r', { lines }), ...more] }).savings;

  it('is the usual price minus what was paid, with its discounts', () => {
    const l = offer({ id: 'x' });
    const discount = line({ kind: 'discount', forLineId: 'x', cents: -30 });
    expect(savings([l])).toEqual({ cents: 108, items: 1, withoutUsual: 0 });
    expect(savings([l, discount]).cents).toBe(138);
  });

  it('counts only the planned part, over all slips', () => {
    expect(savings([offer()], { i1: 1 }).cents).toBe(54);
    expect(savings([offer()], { i1: 2 }, [receipt('s', { lines: [offer()] })]).cents).toBe(108);
    const loose = offer({ loose: true, packs: 1, packGrams: 1000 });
    expect(savings([loose], { i1: 500 }).cents).toBe(54);
    expect(savings([offer(), line({ listItemId: 'i1', packs: 2 })])).toEqual({
      cents: 0,
      items: 0,
      withoutUsual: 0,
    });
  });

  it('shows a negative saving, and lists an unknown usual price', () => {
    expect(savings([offer({ usualCents: 200 })]).cents).toBe(-50);
    expect(savings([offer({ usualCents: null })])).toEqual({ cents: 0, items: 0, withoutUsual: 1 });
  });

  it('ignores unplanned offers and other lines', () => {
    expect(savings([offer({ listItemId: null }), offer({ listItemId: 'i9' })]).cents).toBe(0);
    expect(savings([offer({ promo: false })]).cents).toBe(0);
  });
});
