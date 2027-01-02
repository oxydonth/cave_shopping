// Every page is invented.
import { describe, expect, it } from 'vitest';
import { ReadError } from './offer.ts';
import { readProductPage, readRange } from './range.ts';
import { productPage, rangeHit, rangePage, type RangeHit } from './testing/pages.ts';

let next = 0;
const hit = (changes: Partial<RangeHit> = {}) => rangeHit({ objectID: `${3000 + next++}`, ...changes });
const read = (...hits: RangeHit[]) => readRange(rangePage(hits));

describe('a category page of the range', () => {
  it('gives name, maker, price and pack, each product once', () => {
    const one = hit();
    expect(read(one, one).products).toEqual([
      {
        articleNo: one.objectID,
        title: 'Testquark',
        brand: 'Beispielgut',
        priceCents: 100,
        pack: { amount: 500, unit: 'g', loose: false },
        packCount: 1,
        packText: '500-g-Becher',
        hints: [],
      },
    ]);
  });

  it.each([
    ['4x125-g-Becher', 2, 'kg', { amount: 500, unit: 'g', loose: false }],
    ['4×125-g-Packung', 2, 'kg', { amount: 500, unit: 'g', loose: false }],
    ['1-Liter-Packung', 1, 'Liter', { amount: 1000, unit: 'ml', loose: false }],
    ['10-Stück-Packung', null, '', { amount: 10, unit: 'piece', loose: false }],
    ['4er-Netz', null, '', { amount: 4, unit: 'piece', loose: false }],
    ['kg-Preis', 1, 'kg', { amount: 1000, unit: 'g', loose: true }],
    ['Becher', 4, 'kg', { amount: 250, unit: 'g', loose: false }],
    ['Packung', null, '', null],
  ])('reads the pack "%s"', (salesUnit, base, basePriceScale, pack) => {
    const basePrice = base === null ? [] : [{ basePriceValue: base, basePriceScale }];
    const page = read(hit({ salesUnit, basePrice }));
    expect(page.products.map((p) => p.pack)).toEqual([pack]);
    expect(page.noPack).toBe(pack ? 0 : 1);
  });

  it('takes the drained weight of a tin', () => {
    const tin = hit({
      salesUnit: '640-g-Dose',
      isDrainedWeight: true,
      drainedWeightValue: 250,
      drainedWeightUnit: 'g',
      basePrice: [{ basePriceValue: 4, basePriceScale: 'kg (ATG)' }],
    });
    expect(read(tin).products[0]!.pack).toEqual({ amount: 250, unit: 'g', loose: false });
  });

  it('takes of an offer the old price only, and none without it', () => {
    const offers = [
      hit({ price: 0.5, strikePrice: 1, promoText: '-50 %' }),
      hit({ price: 0.5, strikePrice: 1, promoted: true }),
      hit({ price: 0.5, promoted: true }),
      hit({ price: 0.5, strikePrice: 1, strikePriceLabel: 'UVP', promoted: true }),
      hit({ price: 0.5, validFrom: '2030-03-04', validUntil: '2030-03-09' }),
    ];
    const page = read(...offers);
    // the base price of the page is that of the price shown
    expect(page.products.map((p) => p.priceCents)).toEqual([100, 100]);
    expect(page.offerOnly).toBe(3);
  });

  it('never makes a price of recalled goods, on a list or on a page of their own', () => {
    expect(read(hit({ isRecall: true })).products).toEqual([]);
    expect(readProductPage(productPage(hit({ isRecall: true }))).products).toEqual([]);
  });

  it.each([
    ['announced', { isComingSoon: true }],
    ['valid for ten days', { validFrom: '2030-03-01', validUntil: '2030-03-11' }],
    ['with a second label', { promoText2: 'Nur diese Woche' }],
  ])('takes no price of goods %s without an old one', (_, changes) => {
    expect(read(hit(changes))).toMatchObject({ products: [], offerOnly: 1 });
  });

  it.each(['Weihnachten', 'Osternaschereien', 'Silvester'])('leaves out what stands under %s', (name) => {
    expect(read(hit({ categories: [name] }))).toMatchObject({ products: [], seasonal: 1 });
  });

  it('takes a lasting lower price as the price', () => {
    expect(read(hit({ price: 1, strikePrice: 2 })).products[0]!.priceCents).toBe(100);
  });

  it('leaves goods of a season out, and counts them and what it cannot read', () => {
    const page = readRange(
      rangePage(
        [
          hit({ categories: ['Milchprodukte', 'Wintersortiment'] }),
          hit({ isAvailable: false }),
          hit({ name: '' }),
          hit({ price: 0 }),
        ],
        0,
        6,
      ),
    );
    expect(page).toMatchObject({ products: [], seasonal: 1, noPrice: 1, badItems: 3, seen: 3 });
  });

  it('reads a single product’s page the same way', () => {
    const page = readProductPage(productPage(hit({ name: 'Testbrause' })));
    expect(page.products.map((p) => [p.title, p.priceCents])).toEqual([['Testbrause', 100]]);
    const season = hit({ categoryIDs: ['wintersortiment'] });
    expect(readProductPage(productPage(season))).toMatchObject({ products: [], seasonal: 1 });
    expect(() => readProductPage(rangePage([hit()]))).toThrow(ReadError);
  });

  it('weighs by the price per kilogram what the text gives no weight for', () => {
    const basePrice = [{ basePriceValue: 2.5, basePriceScale: 'kg' }];
    const tin = read(hit({ salesUnit: '425-ml-Dose', price: 1, basePrice }));
    expect(tin.products[0]!.pack).toEqual({ amount: 400, unit: 'g', loose: false });
  });

  it.each([
    ['500-g-Packung', 1.99, 1.99],
    ['150-g-Dose', 1.95, 15],
    ['200-g-Packung', 3.99, 26.6],
    // a size this file cannot read still names its weight
    ['2 mal 250 g im Doppelpack', 1, 2],
  ])('weighs nothing against the weight in "%s"', (salesUnit, price, basePriceValue) => {
    const page = read(hit({ salesUnit, price, basePrice: [{ basePriceValue, basePriceScale: 'kg' }] }));
    expect(page.products.map((p) => p.pack)).toEqual([null]);
    expect(page.noPack).toBe(1);
  });

  it('counts where text and price per kilogram disagree', () => {
    const basePrice = [{ basePriceValue: 2, basePriceScale: 'kg' }];
    const page = read(hit({ price: 1, basePrice }), hit({ price: 1.5, basePrice }), hit({ basePrice: [] }));
    expect(page).toMatchObject({ baseChecked: 2, baseAgreed: 1 });
  });

  it('reads the weight of a dispenser', () => {
    const basePrice = [{ basePriceValue: 5, basePriceScale: 'kg' }];
    const page = read(hit({ salesUnit: '340-g-Spender', price: 1.7, basePrice }));
    expect(page.products[0]!.pack).toEqual({ amount: 340, unit: 'g', loose: false });
  });

  it('takes out of names the marks that turn the writing direction', () => {
    const marked = hit({ name: 'Test\u202equark\u2066\u200f', brandName: '\u061cBeispiel\u200egut' });
    expect(read(marked).products[0]).toMatchObject({ title: 'Testquark', brand: 'Beispielgut' });
  });

  it('says it of a page without its data', () => {
    expect(() => readRange('<html></html>')).toThrow(ReadError);
  });

  it('says organic where the maker is only that', () => {
    expect(read(hit({ brandName: 'BIO' })).products[0]).toMatchObject({ title: 'Bio Testquark' });
    expect(read(hit({ brandName: 'GUT BIO', name: 'Bio-Quark' })).products[0]!.title).toBe('Bio-Quark');
  });
});
