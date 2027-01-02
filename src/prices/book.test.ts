// All offers, prices and shops are invented.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { addDays } from '../domain/dates.ts';
import type { Offer, PriceBookInput, PricePoint, ShopPrice, StarterPrice } from '../domain/types.ts';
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
    expect(quote(other)).toMatchObject([{ basis: 'estimate', chain: 'nord', priceCents: 300 }]);
    const promo = book({ points: [point({ promo: true, priceCents: 10 })] });
    expect(quote(promo).every((q) => q.basis === 'estimate' && q.priceCents !== 10)).toBe(true);
  });

  it('takes the middle price of the other shops, with its pack, where a shop was never seen', () => {
    const egg = (chain: string, packGrams: number, priceCents: number) =>
      point({ ingredientId: 'egg', chain, packGrams, priceCents });
    const b = book({
      points: [egg('sued', 610, 160), egg('west', 366, 130), egg('ost', 610, 200)],
    });
    expect(b.quotes('egg', 'nord', today, [])).toMatchObject([
      { basis: 'estimate', chain: 'nord', packGrams: 610, priceCents: 200 },
    ]);
  });

  it('puts the own price of a shop, however old, before what others ask', () => {
    const b = book({
      points: [point({ seenOn: addDays(today, -100), priceCents: 180 }), point({ chain: 'sued' })],
    });
    expect(quote(b)).toMatchObject([{ basis: 'estimate', priceCents: 180, asOf: addDays(today, -100) }]);
  });

  it('ignores a receipt dated after today', () => {
    const b = book({ points: [point({ seenOn: addDays(today, 3) })] });
    for (const on of [today, addDays(today, 5)])
      expect(quote(b, 'onion', on)).toMatchObject([{ basis: 'estimate', priceCents: 200 }]);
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

describe('prices a shop publishes itself', () => {
  const shop = (changes: Partial<ShopPrice> = {}): ShopPrice => ({
    id: 's1',
    chain: 'nord',
    articleNo: '1',
    title: 'Speisezwiebeln',
    priceCents: 129,
    pack: { amount: 1000, unit: 'g', loose: false },
    packCount: 1,
    packText: '1 kg',
    hints: [],
    seenOn: today,
    ...changes,
  });
  const told = (b: ReturnType<typeof book>) => quote(b).map((q) => [q.basis, q.source, q.priceCents, q.asOf]);

  it('is a known price of that shop, with where it is from and its day', () => {
    expect(told(book({ shopPrices: [shop()] }))).toEqual([['known', 'shop', 129, today]]);
  });

  it('counts before our own receipt only where it is newer, and before any leaflet', () => {
    const before = addDays(today, -7);
    const older = point({ seenOn: before });
    expect(told(book({ shopPrices: [shop()], points: [older] }))).toEqual([['known', 'shop', 129, today]]);
    const own = [['known', 'receipt', 149, today]];
    expect(told(book({ shopPrices: [shop({ seenOn: before })], points: [point()] }))).toEqual(own);
    expect(told(book({ shopPrices: [shop()], points: [point()] }))).toEqual(own);
    const leaflet = point({ source: 'leafletUsual', priceCents: 99 });
    expect(told(book({ shopPrices: [shop({ seenOn: before })], points: [leaflet] }))).toEqual([
      ['known', 'shop', 129, before],
    ]);
  });

  it('takes the cheapest of several ordinary ones and keeps organic apart', () => {
    const shopPrices = [
      shop(),
      shop({ id: 's2', priceCents: 99 }),
      shop({ id: 's3', title: 'Bio-Speisezwiebeln', priceCents: 199 }),
    ];
    expect(quote(book({ shopPrices })).map((q) => [q.priceCents, q.organic])).toEqual([
      [99, false],
      [199, true],
    ]);
  });

  it('never asks about it: what is not certain is not used', () => {
    const b = book({ shopPrices: [shop({ title: 'Zwiebeln, verschiedene Sorten' })] });
    expect(b.questions(new Set(ingredients.keys()))).toEqual([]);
    expect(told(b).map(([basis]) => basis)).toEqual(['estimate']);
    expect(b.history('onion')).toEqual([]);
  });

  it('is an estimate in a shop that publishes nothing, and goes out with age', () => {
    const b = book({ shopPrices: [shop()] });
    expect(b.quotes('onion', 'penny', today, []).map((q) => [q.basis, q.priceCents, q.chain])).toEqual([
      ['estimate', 129, 'penny'],
    ]);
    const old = book({ shopPrices: [shop({ seenOn: addDays(today, -43) })] });
    expect(quote(old).map((q) => q.basis)).toEqual(['estimate']);
  });
});

describe('a price others reported', () => {
  const open = (seenOn: string, chain = 'nord', count = 3) => [
    {
      ingredientId: 'onion',
      centsPerKg: 90,
      count,
      newest: seenOn,
      shops: { [chain]: { priceCents: 99, packGrams: 1000, loose: false, seenOn } },
    },
  ];
  const told = (changes: Partial<PriceBookInput>) =>
    quote(book(changes)).map((q) => [q.basis, q.source, q.priceCents]);

  it('is the shop’s price for ninety days, and says how many reports there are', () => {
    const b = book({ open: open(addDays(today, -90)) });
    expect(quote(b).find((q) => q.basis === 'known')).toMatchObject({ source: 'reported', reports: 3 });
    expect(told({ open: open(addDays(today, -91)) }).map((q) => q[0])).not.toContain('known');
    expect(told({ open: open(addDays(today, 1)) }).map((q) => q[0])).not.toContain('known');
  });

  it('counts only from three reports on', () => {
    expect(told({ open: open(today, 'nord', 2) })).toEqual(told({}));
  });

  it('never replaces a fresh price of our own, however old beside it', () => {
    const own = [['known', 'receipt', 149]];
    const older = point({ seenOn: addDays(today, -40) });
    expect(told({ open: open(today), points: [older] })).toEqual(own);
  });

  it('says something of its own size only and takes no other size away', () => {
    const half = point({ chain: 'other', packGrams: 500, priceCents: 80 });
    const sizes = quote(book({ open: open(today), points: [half] }));
    expect(sizes.map((q) => [q.packGrams, q.basis]).sort()).toEqual(
      [
        [1000, 'known'],
        [500, 'estimate'],
      ].sort(),
    );
  });

  it('is an estimate elsewhere, before our own invented one', () => {
    const [only] = quote(book({ open: open(today, 'other') }));
    expect([only!.basis, only!.source, only!.asOf, only!.reports]).toEqual([
      'estimate',
      'reported',
      today,
      3,
    ]);
    const [invented] = quote(book());
    expect(only!.priceCents).toBeLessThan(invented!.priceCents);
  });
});

describe('a shop that publishes nothing', () => {
  const at = (chain: string, packGrams: number, priceCents: number, organic = false) =>
    point({ chain, packGrams, priceCents, organic, ref: `${chain}${packGrams}${organic}` });
  const best = (b: ReturnType<typeof book>, chain: string) =>
    Math.min(...b.quotes('onion', chain, today, []).map((q) => q.priceCents / q.packGrams));
  const everywhere = (points: PricePoint[]) => {
    const b = book({ points });
    return ['unseen', ...new Set(points.map((p) => p.chain))].map((chain) => best(b, chain));
  };

  it('gets all ordinary sizes of the middle shop', () => {
    const b = book({ points: [at('a', 250, 50), at('a', 1250, 180)] });
    const sizes = b.quotes('onion', 'unseen', today, []).map((q) => q.packGrams);
    expect(sizes.sort()).toEqual([1250, 250].sort());
  });

  it.each([
    ['one shop', [at('a', 250, 50), at('a', 1250, 180)]],
    ['a shop we know one size of', [at('a', 250, 50), at('a', 1250, 180), at('b', 1250, 180)]],
    ['organic being the cheapest', [at('a', 250, 75), at('a', 750, 90, true)]],
  ])('is not dearer only because its prices are estimates: %s', (_, points) => {
    const [unseen, ...shops] = everywhere(points);
    expect(unseen).toBe(Math.min(...shops));
  });
});
