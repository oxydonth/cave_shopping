// All offers, prices and shops are invented.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { addDays } from '../domain/dates.ts';
import type { Offer, PriceBookInput, PricePoint, StarterPrice } from '../domain/types.ts';
import { createPriceBook } from './book.ts';
import { pointsFromOffers } from './observe.ts';
import { decisionKey, titleKey } from './match.ts';
import { shared } from './testing.ts';

const today = '2030-03-04';

const offer = (changes: Partial<Offer> = {}): Offer => ({
  id: 'o1',
  chain: 'nord',
  title: 'Speisezwiebeln',
  priceCents: 99,
  usualCents: 149,
  pack: { amount: 1000, unit: 'g', loose: false },
  packCount: 1,
  packText: '1 kg',
  hints: [],
  validFrom: today,
  validTo: addDays(today, 5),
  validToAssumed: false,
  condition: 'none',
  source: 'auto',
  fetchedAt: `${today}T08:00:00Z`,
  ...changes,
});

const point = (changes: Partial<PricePoint> = {}): PricePoint => ({
  ingredientId: 'onion',
  chain: 'nord',
  packGrams: 1000,
  packCount: 1,
  loose: false,
  organic: false,
  priceCents: 149,
  seenOn: today,
  source: 'receipt',
  promo: false,
  titleKey: null,
  ref: 'r1',
  ...changes,
});

const starter = (ingredientId: string, centsPerKg: number): StarterPrice => ({
  ingredientId,
  centsPerKg,
  quality: 'assumed',
  count: 0,
  asOf: '2030-01-01',
});

const book = (changes: Partial<PriceBookInput> = {}) =>
  createPriceBook({
    offers: [],
    points: [],
    decisions: [],
    ingredients: [...ingredients.values()],
    starter: [starter('onion', 200), starter('carrot', 120), starter('egg', 600), starter('milk-3-5', 120)],
    brands: [],
    shared,
    notSold: [],
    today,
    ...changes,
  });

const quote = (b: ReturnType<typeof book>, id = 'onion', on = today, cards: string[] = []) =>
  b.quotes(id, 'nord', on, cards);

describe('where a price comes from', () => {
  it('is an offer while it runs, the usual price beside it', () => {
    const b = book({ offers: [offer()], points: [point()] });
    expect(quote(b).map((q) => [q.basis, q.priceCents])).toEqual([
      ['offer', 99],
      ['known', 149],
    ]);
    expect(quote(b, 'onion', addDays(today, 6)).map((q) => q.basis)).toEqual(['known']);
  });

  it('is known for 42 days for vegetables, then an estimate, and forgotten after a year', () => {
    const b = book({ points: [point()] });
    expect(quote(b, 'onion', addDays(today, 42))[0]).toMatchObject({ basis: 'known', priceCents: 149 });
    expect(quote(b, 'onion', addDays(today, 43))[0]).toMatchObject({ basis: 'estimate', priceCents: 149 });
    const old = quote(b, 'onion', addDays(today, 366));
    expect(old).toMatchObject([{ basis: 'estimate', priceCents: 200 }]);
  });

  it('of another shop counts before the starting estimate, an offer price never', () => {
    const other = book({
      points: [point({ chain: 'sued', priceCents: 300 }), point({ chain: 'west', priceCents: 100 })],
    });
    expect(quote(other)).toMatchObject([{ basis: 'estimate', chain: 'nord', priceCents: 100 }]);
    const promo = book({ points: [point({ promo: true, priceCents: 10 })] });
    expect(quote(promo).every((q) => q.basis === 'estimate' && q.priceCents !== 10)).toBe(true);
  });

  it('gives no shop an advantage by what is not known of it', () => {
    const b = book({
      points: [
        point({ ingredientId: 'egg', chain: 'sued', packGrams: 610, priceCents: 160 }),
        point({ ingredientId: 'egg', chain: 'west', packGrams: 610, priceCents: 180 }),
      ],
    });
    const of = (chain: string) =>
      b.quotes('egg', chain, today, []).map((q) => [q.basis, q.packGrams, q.priceCents]);
    // the smaller box of the starting estimate is not made up for the shop not seen
    expect(of('nord')).toEqual([['estimate', 610, 160]]);
    expect(of('ost')).toEqual(of('nord'));
    expect(of('sued')).toEqual([['known', 610, 160]]);
  });

  it('estimates from outdated prices alike for every shop, where none is known', () => {
    const b = book({
      points: [
        point({ seenOn: addDays(today, -100), priceCents: 180 }),
        point({ chain: 'sued', seenOn: addDays(today, -100), priceCents: 160 }),
      ],
    });
    for (const chain of ['nord', 'sued', 'west'])
      expect(b.quotes('onion', chain, today, [])).toMatchObject([{ basis: 'estimate', priceCents: 160 }]);
  });

  it('does not take a receipt dated after today as known', () => {
    const b = book({ points: [point({ seenOn: addDays(today, 3) })] });
    expect(quote(b)[0]).toMatchObject({ basis: 'estimate' });
    expect(quote(b, 'onion', addDays(today, 5))[0]).toMatchObject({ basis: 'estimate' });
  });

  it('hands out what no caller can change', () => {
    const b = book({ points: [point()] });
    const quotes = quote(b);
    expect(() => quotes.pop()).toThrow();
    expect(() => Object.assign(quotes[0]!, { priceCents: 1 })).toThrow();
    expect(quote(b)[0]!.priceCents).toBe(149);
  });

  it('is estimated for each size, rounded up, and one kg for loose goods', () => {
    expect(quote(book(), 'egg').map((q) => [q.packGrams, q.priceCents])).toEqual(
      expect.arrayContaining([
        [610, 366],
        [366, 220],
      ]),
    );
    expect(quote(book(), 'carrot')).toMatchObject([{ loose: true, packGrams: 1000, priceCents: 120 }]);
  });

  it('is for one pack and what was paid beats a leaflet', () => {
    const b = book({
      points: [
        point({ packCount: 2, priceCents: 259 }),
        point({ source: 'leafletUsual', priceCents: 199, seenOn: addDays(today, 1) }),
      ],
    });
    expect(quote(b).map((q) => q.priceCents)).toEqual([130]);
  });

  it('with a card or an app is only for a household that has it', () => {
    const b = book({ offers: [offer({ condition: 'card' })] });
    expect(quote(b).some((q) => q.basis === 'offer')).toBe(false);
    expect(quote(b, 'onion', today, ['nord:app']).some((q) => q.basis === 'offer')).toBe(false);
    // the card of another shop is no card of this one
    expect(quote(b, 'onion', today, ['sued:card']).some((q) => q.basis === 'offer')).toBe(false);
    expect(quote(b, 'onion', today, ['nord:card']).some((q) => q.basis === 'offer')).toBe(true);
  });

  it('of several packs is for all of them, of loose goods per kg', () => {
    const b = book({
      offers: [
        offer({ packCount: 2, priceCents: 150, condition: 'multiBuy' }),
        offer({ id: 'o2', title: 'Möhren', priceCents: 15, pack: { amount: 100, unit: 'g', loose: true } }),
      ],
    });
    expect(quote(b)[0]).toMatchObject({ packCount: 2, priceCents: 150 });
    expect(quote(b, 'carrot').find((q) => q.basis === 'offer')).toMatchObject({
      loose: true,
      packGrams: 1000,
      priceCents: 150,
    });
  });

  it('turns pieces and litres into grams, or names the gap', () => {
    const eggs = offer({ title: 'Eier', priceCents: 200, pack: { amount: 10, unit: 'piece', loose: false } });
    const milk = offer({
      id: 'o2',
      title: 'Vollmilch',
      priceCents: 109,
      pack: { amount: 1000, unit: 'ml', loose: false },
    });
    const b = book({ offers: [eggs, milk] });
    expect(quote(b, 'egg')[0]).toMatchObject({ basis: 'offer', packGrams: 610 });
    expect(quote(b, 'milk-3-5')[0]).toMatchObject({ basis: 'offer', packGrams: 1030 });
    const rice = offer({ title: 'Basmatireis', pack: { amount: 2, unit: 'piece', loose: false } });
    expect(book({ offers: [rice] }).gaps(['basmati-rice', 'onion'], 'nord')).toEqual(['basmati-rice']);
  });
});

describe('the book', () => {
  it('asks about unclear offers of the foods needed, the best saving first', () => {
    const b = book({
      offers: [
        offer({ title: 'Zwiebeln mariniert', priceCents: 190 }),
        offer({ id: 'o2', title: 'Möhren mariniert', priceCents: 10 }),
      ],
    });
    expect(b.questions(new Set(['onion'])).map((q) => q.offerId)).toEqual(['o1']);
    const both = b.questions(new Set(['onion', 'carrot']));
    expect(both.map((q) => [q.offerId, q.savingCents])).toEqual([
      ['o2', 110],
      ['o1', 10],
    ]);
  });

  it('leaves out prices of a product that has been named otherwise', () => {
    const key = titleKey(offer({ title: 'Zaubertopf' }));
    const b = book({
      points: [point({ titleKey: key })],
      decisions: [[decisionKey('nord', key), { verdict: 'never', ingredientIds: [], centsPerKg: null }]],
    });
    expect(b.history('onion')).toEqual([]);
  });

  it('forgets "not sold" once a receipt shows it there', () => {
    const notSold = [{ chain: 'nord', ingredientId: 'onion', setOn: addDays(today, -1) }];
    expect(book({ notSold }).notSold).toHaveLength(1);
    expect(book({ notSold, points: [point()] }).notSold).toEqual([]);
  });

  it('says which share is estimated', () => {
    const b = book({ points: [point()] });
    const known = quote(b)[0]!;
    const guess = quote(b, 'carrot')[0]!;
    expect(b.estimatedShare([{ quote: known, count: 1 }])).toBe(0);
    expect(
      b.estimatedShare([
        { quote: known, count: 1 },
        { quote: guess, count: 1 },
      ]),
    ).toBeCloseTo(120 / 269);
  });

  it('is quick with many offers and prices', () => {
    const offers = Array.from({ length: 1000 }, (_, i) => offer({ id: `o${i}` }));
    const points = Array.from({ length: 5000 }, (_, i) =>
      point({ seenOn: addDays(today, -(i % 300)), ref: `r${i}` }),
    );
    const start = performance.now();
    const b = book({ offers, points });
    for (let i = 0; i < 10_000; i++) b.quotes('onion', 'nord', today, []);
    expect(performance.now() - start).toBeLessThan(5000);
  });
});

describe('prices from offers', () => {
  const offers = [offer()];
  const { matches } = book({ offers });
  it('are the offer price and the crossed-out one', () => {
    expect(pointsFromOffers(offers, matches).map((p) => [p.source, p.priceCents, p.promo])).toEqual([
      ['leafletOffer', 99, true],
      ['leafletUsual', 149, false],
    ]);
  });
  it('write the usual price again only when it changes or after 30 days', () => {
    const [, usual] = pointsFromOffers(offers, matches);
    const again = (seenOn: string, priceCents = 149) =>
      pointsFromOffers(offers, matches, [{ ...usual!, seenOn, priceCents }]).length;
    expect(again(addDays(today, -30))).toBe(1);
    expect(again(addDays(today, -31))).toBe(2);
    expect(again(today, 139)).toBe(2);
  });
});
