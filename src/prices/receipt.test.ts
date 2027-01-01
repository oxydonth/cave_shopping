// All receipts, shops and prices are invented.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { addDays } from '../domain/dates.ts';
import type { ListItem, MatchResult, Offer, PricePoint, Receipt, ReceiptLine } from '../domain/types.ts';
import { pointsFromReceipt } from './observe.ts';
import {
  checkReceipt,
  countedReceipts,
  draftReceipt,
  finishReceipt,
  receiptSummary,
  stockFromReceipt,
} from './receipt.ts';

const date = '2030-03-04';

const line = (changes: Partial<ReceiptLine> = {}): ReceiptLine => ({
  id: 'l1',
  kind: 'item',
  text: '',
  ingredientId: 'onion',
  listItemId: null,
  forLineId: null,
  packs: 1,
  packGrams: 1000,
  loose: false,
  cents: 129,
  priceFrom: 'typed',
  titleKey: null,
  promo: false,
  usualCents: null,
  toStock: true,
  ...changes,
});

const receipt = (lines: ReceiptLine[], changes: Partial<Receipt> = {}): Receipt => ({
  id: 'r1',
  chain: 'nord',
  date,
  totalCents: lines.reduce((sum, l) => sum + l.cents, 0),
  planId: null,
  trip: null,
  state: 'done',
  slipKey: null,
  distinct: false,
  lines,
  ...changes,
});

const offer: Offer = {
  id: 'o1',
  chain: 'nord',
  title: 'Speisezwiebeln',
  priceCents: 129,
  usualCents: 179,
  pack: { amount: 1000, unit: 'g', loose: false },
  packCount: 1,
  packText: '1 kg',
  hints: [],
  validFrom: date,
  validTo: addDays(date, 5),
  validToAssumed: false,
  condition: 'none',
  source: 'auto',
  fetchedAt: '',
};
const certain: MatchResult = {
  status: 'certain',
  ingredientIds: ['onion'],
  organic: false,
  suggested: ['onion'],
  reason: 'rule',
};
const known = (points: PricePoint[] = [], offers: Offer[] = [offer]) => ({
  offers,
  matches: new Map(offers.map((o) => [o.id, certain])),
  points,
  ingredients,
});

describe('a draft', () => {
  const row: ListItem = {
    id: 'i1',
    ingredientId: 'onion',
    text: 'Zwiebeln',
    packs: [{ grams: 500, count: 2 }],
    chain: 'nord',
    list: 'week',
    checked: true,
    checkedPacks: [{ grams: 1000, count: 1 }],
    finished: { trip: 1, on: date },
    part: 1,
    neededGrams: 1000,
    source: 'plan',
    weekPlanId: 'p1',
  };
  it('takes what was really bought and calls its price predicted', () => {
    const draft = draftReceipt({
      id: 'r1',
      chain: 'nord',
      date,
      planId: 'p1',
      trip: 1,
      rows: [row],
      expected: () => 149,
      lineId: () => 'l1',
    });
    expect(draft.lines).toMatchObject([{ packGrams: 1000, packs: 1, cents: 149, priceFrom: 'predicted' }]);
    expect(pointsFromReceipt({ ...draft, state: 'done' })).toEqual([]);
  });
});

describe('the sums', () => {
  const lines = [
    line({ cents: 300 }),
    line({ id: 'l2', kind: 'nonFood', cents: 100 }),
    line({ id: 'l3', kind: 'deposit', cents: 25 }),
    line({ id: 'l4', kind: 'discount', forLineId: 'l2', cents: -10 }),
    line({ id: 'l5', kind: 'discount', forLineId: null, cents: -10 }),
  ];
  it('add up to the total, a basket discount shared with the last cent to food', () => {
    const summary = receiptSummary(receipt(lines));
    expect(summary).toEqual({ foodCents: 292, nonFoodCents: 88, depositCents: 25, itemised: true });
    expect(summary.foodCents + summary.nonFoodCents + summary.depositCents).toBe(405);
  });
  it('count a confirmed difference and a bare total as food', () => {
    expect(receiptSummary(receipt(lines, { totalCents: 500 })).foodCents).toBe(387);
    expect(checkReceipt(receipt(lines, { totalCents: 500 })).differenceCents).toBe(95);
    expect(receiptSummary(receipt([], { totalCents: 500 }))).toMatchObject({
      foodCents: 500,
      itemised: false,
    });
  });
});

describe('done', () => {
  const done = (l: ReceiptLine, k = known()) => finishReceipt(receipt([l], { state: 'draft' }), k);

  it('sees an offer price per pack and keeps the usual one', () => {
    const { receipt: r, points } = done(line({ packs: 2, cents: 258 }));
    expect(r.lines[0]).toMatchObject({ promo: true, usualCents: 358 });
    expect(r.slipKey).toBe('nord|2030-03-04|258');
    expect(points).toMatchObject([{ priceCents: 258, packCount: 2, promo: true }]);
  });

  it('takes the lower of the crossed-out price and the one paid lately', () => {
    const paid = done(line(), known()).points[0]!;
    const before = { ...paid, promo: false, priceCents: 149, seenOn: addDays(date, -90) };
    expect(done(line(), known([before])).receipt.lines[0]!.usualCents).toBe(149);
    const older = { ...before, seenOn: addDays(date, -91) };
    expect(done(line(), known([older])).receipt.lines[0]!.usualCents).toBe(179);
  });

  it('knows no usual price without either', () => {
    const plain = { ...offer, usualCents: null };
    expect(done(line(), known([], [plain])).receipt.lines[0]).toMatchObject({
      promo: true,
      usualCents: null,
    });
  });

  it('is no offer at another price, unless a discount is linked', () => {
    expect(done(line({ cents: 139 })).receipt.lines[0]!.promo).toBe(false);
    const r = finishReceipt(
      receipt([line({ cents: 179 }), line({ id: 'l2', kind: 'discount', forLineId: 'l1', cents: -30 })]),
      known(),
    );
    expect(r.receipt.lines[0]!.promo).toBe(true);
    expect(r.points).toMatchObject([{ priceCents: 149 }]);
  });

  it('makes no price of offer sets mixed with single packs', () => {
    const two = { ...offer, packCount: 2, priceCents: 200, usualCents: 358, condition: 'multiBuy' as const };
    const mixed = done(line({ packs: 3, cents: 379 }), known([], [two]));
    expect(mixed.receipt.lines[0]!.promo).toBe(true);
    expect(mixed.points).toEqual([]);
  });

  it('compares loose goods per kg and stores their price per kg', () => {
    const loose = {
      ...offer,
      priceCents: 100,
      usualCents: 150,
      pack: { amount: 1000, unit: 'g' as const, loose: true },
    };
    const { receipt: r, points } = done(line({ loose: true, packGrams: 730, cents: 73 }), known([], [loose]));
    expect(r.lines[0]).toMatchObject({ promo: true, usualCents: 109 });
    expect(points).toMatchObject([{ packGrams: 1000, priceCents: 100, loose: true }]);
  });

  it('makes no price of a refund', () => {
    expect(done(line({ cents: -129 })).points).toEqual([]);
  });
});

describe('one slip', () => {
  const a = receipt([line()], { id: 'a', totalCents: 500 });
  const b = receipt([line(), line({ id: 'l2' })], { id: 'b', totalCents: 500 });
  it('typed twice counts once until somebody says otherwise', () => {
    expect(countedReceipts([a, b])).toEqual({ counted: [b], asked: [['b', 'a']] });
    expect(countedReceipts([{ ...a, distinct: true }, b]).counted).toHaveLength(2);
  });

  it('adds the same stock from both phones', () => {
    const ref = (r: Receipt) =>
      stockFromReceipt(r, [], [], ingredients).map((x) => (x.do === 'enter' ? x.ref : ''));
    expect(ref(a)).toEqual(ref({ ...a, id: 'other', lines: [line({ id: 'l9' })] }));
    expect(ref({ ...a, distinct: true })).not.toEqual(ref(a));
    expect(ref(a)[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('enters one lot per pack, not what the list already added', () => {
    const r = receipt([
      line({ packs: 2 }),
      line({ id: 'l2', listItemId: 'i1' }),
      line({ id: 'l3', toStock: false }),
      line({ id: 'l4', ingredientId: 'peas-frozen', packGrams: 450 }),
    ]);
    expect(stockFromReceipt(r, [], [], ingredients)).toMatchObject([
      { ingredientId: 'onion', grams: 1000, place: 'cupboard' },
      { ingredientId: 'onion', grams: 1000, origin: 'bought', gotOn: date },
      { ingredientId: 'peas-frozen', place: 'freezer' },
    ]);
  });
});
