import { describe, expect, it } from 'vitest';
import { ingredients } from '../../data/ingredients/index.ts';
import type { ListItem, Offer, PriceQuote, ShopOption } from '../../domain/types.ts';
import {
  acceptedOf,
  priceDay,
  priceLines,
  productText,
  shopChoice,
  toAccepted,
  type Accepted,
} from './lines.ts';

const quote = (patch: Partial<PriceQuote> = {}): PriceQuote => ({
  ingredientId: 'carrot',
  chain: 'shop-a',
  packGrams: 1000,
  packCount: 1,
  loose: false,
  priceCents: 80,
  basis: 'offer',
  asOf: '2027-01-04',
  organic: false,
  offerId: 'o1',
  ...patch,
});
const usual = quote({ basis: 'estimate', priceCents: 150, offerId: undefined as never });
delete usual.offerId;

const offer: Offer = {
  id: 'o1',
  chain: 'shop-a',
  title: 'Möhren',
  priceCents: 80,
  usualCents: null,
  pack: { amount: 1000, unit: 'g', loose: false },
  packCount: 1,
  packText: '1 kg',
  hints: [],
  validFrom: '2027-01-04',
  validTo: '2027-01-09',
  validToAssumed: false,
  condition: 'card',
  source: 'manual',
  fetchedAt: '2027-01-04T05:00:00Z',
};

const week = (patch: Partial<Accepted['totals']> = {}): Accepted => ({
  planId: 'plan',
  choices: {
    carrot: { chain: 'shop-a', grams: 1730, packs: [{ grams: 1000, count: 2 }], quotes: [quote()] },
  },
  totals: {
    chains: ['shop-a'],
    main: 'shop-a',
    tillCents: 160,
    foodCostCents: 144,
    estimatedCents: 0,
    basis: 'offers',
    tripDay: '2027-01-09',
    ...patch,
  },
  usual: null,
});

const row: ListItem = {
  id: 'row',
  ingredientId: 'carrot',
  text: '',
  packs: [{ grams: 1000, count: 2 }],
  chain: 'shop-a',
  list: 'week',
  checked: false,
  checkedPacks: null,
  finished: null,
  part: 1,
  neededGrams: 1730,
  source: 'plan',
  weekPlanId: 'plan',
};

const book = { quotes: () => [usual], matches: new Map() };
const price = (day: string, offers = [offer]) => priceLines([row], week(), book, offers, day, [])[0]!;

describe('the price of a row', () => {
  it('takes the accepted offer while it is there and runs', () => {
    expect(price('2027-01-09')).toMatchObject({
      cents: 160,
      basis: 'offer',
      about: false,
      condition: 'card',
      ended: false,
      startsOn: null,
    });
  });

  it('says that it ended, and prices the day as it is', () => {
    expect(price('2027-01-10')).toMatchObject({ cents: 300, basis: 'estimate', about: true, ended: true });
    // Withdrawn by the shop: not in the snapshot any more.
    expect(price('2027-01-09', [])).toMatchObject({ cents: 300, ended: true, condition: 'none' });
    expect(price('2027-01-03')).toMatchObject({ cents: 300, ended: false, startsOn: '2027-01-04' });
  });

  it('leaves out an offer that is another product, without saying that it ended', () => {
    const other = { ...book, matches: new Map([['o1', { status: 'none', ingredientIds: [] }]]) };
    expect(priceLines([row], week(), other as never, [offer], '2027-01-09', [])[0]).toMatchObject({
      cents: 300,
      basis: 'estimate',
      offerId: null,
      ended: false,
    });
  });

  it('is for the shopping day until that has come or something is ticked', () => {
    expect(priceDay('2027-01-09', [row], '2027-01-07')).toBe('2027-01-09');
    expect(priceDay('2027-01-09', [row], '2027-01-10')).toBe('2027-01-10');
    expect(priceDay('2027-01-09', [{ ...row, checked: true }], '2027-01-07')).toBe('2027-01-07');
  });
});

describe("the shop's own words", () => {
  it('name the brand once, and the pack', () => {
    expect(productText({ title: 'Mozzarella', brand: 'Marke', packText: '125 g' })).toBe(
      'Marke Mozzarella, 125 g',
    );
    expect(productText({ title: 'Marke Mozzarella', brand: 'MARKE', packText: '' })).toBe('Marke Mozzarella');
  });
});

describe('the shop and packs of a food', () => {
  const choice = shopChoice(
    (id) => (id === 'plan' ? week() : null),
    () => ingredients,
  );

  it('is that of the accepted week', () => {
    expect(choice('plan', 'carrot', 1730)).toEqual({ chain: 'shop-a', packs: [{ grams: 1000, count: 2 }] });
    // Less is needed by now: other packs from the same prices.
    expect(choice('plan', 'carrot', 900)).toEqual({ chain: 'shop-a', packs: [{ grams: 1000, count: 1 }] });
    expect(choice('other', 'carrot', 900)).toBeNull();
  });

  it('is the usual packs again where the offer is another product', () => {
    const wrong = shopChoice(
      () => week(),
      () => ingredients,
      (offerId) => offerId === 'o1',
    );
    const got = wrong('plan', 'carrot', 1730)!;
    expect(got.chain).toBe('shop-a');
    expect(got.packs).not.toEqual([{ grams: 1000, count: 2 }]);
  });

  it('is the main shop and the usual packs for a food the comparison did not know of', () => {
    const got = choice('plan', 'onion', 100)!;
    expect(got.chain).toBe('shop-a');
    expect(got.packs.length).toBeGreaterThan(0);
  });

  it('keeps the larger part of a food bought in two shops, and names the larger shop', () => {
    const line = (chain: string, ingredientId: string, cents: number) => ({
      id: `${chain}|${ingredientId}`,
      ingredientId,
      chain,
      packs: [{ grams: 500, count: 1 }],
      quote: quote({ chain, ingredientId }),
      buys: [{ quote: quote({ chain, ingredientId }), times: 1 }],
      neededGrams: 500,
      cents,
      estimatedCents: 0,
      confirm: false,
    });
    const option = {
      chains: ['shop-a', 'shop-b'],
      plan: { id: 'plan' },
      lines: [line('shop-a', 'carrot', 50), line('shop-b', 'carrot', 90), line('shop-a', 'onion', 30)],
      tillCents: 170,
      foodCostCents: 170,
      estimatedCents: 0,
    } as unknown as ShopOption;
    const made = toAccepted(
      option,
      { usualChain: null, tripDay: '2027-01-09', shoppingDay: '2027-01-09' },
      [],
    );
    expect(made.choices['carrot']!.chain).toBe('shop-b');
    expect(made.totals.main).toBe('shop-b');
    expect(acceptedOf({ ...made, usual: null })).toMatchObject({ planId: 'plan' });
    expect(acceptedOf({ planId: 'plan', choices: null, totals: {}, usual: null })).toBeNull();
  });
});
