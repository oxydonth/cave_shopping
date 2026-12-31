import { describe, expect, it } from 'vitest';
import { readAldi } from './aldi.ts';
import { ReadError, type ReadOffer } from './offer.ts';
import { aldiPage, aldiProduct, type AldiProduct } from './testing/pages.ts';

// 2030-03-04 is a Monday
const TODAY = '2030-03-06';
const day = (
  products: AldiProduct[],
  startDate = '2030-03-04',
  endDate = '2030-03-09',
  title = 'Getränke',
) => ({
  startDate,
  endDate,
  sections: [{ title, products }],
});
const read = (...products: AldiProduct[]) => readAldi(aldiPage('current', [day(products)]), 'current', TODAY);
const only = (changes: Partial<AldiProduct>): ReadOffer => {
  const { offers } = read(aldiProduct(changes));
  expect(offers).toHaveLength(1);
  return offers[0]!;
};
const validOn = (offer: ReadOffer, on: string) => offer.validFrom <= on && on <= offer.validTo;

describe('fields', () => {
  it('maps a product', () => {
    const offer = only({
      strikePrice: 1.49,
      shortDescription: 'versch. Sorten',
      longDescription: 'Sorten:\n\n * Natur, 2 % Fett\n * Kräuter, 2 % Fett',
      isFreezing: true,
    });
    expect(offer).toEqual({
      id: expect.any(String),
      chain: 'aldi-nord',
      title: 'Testquark',
      brand: 'Beispielgut',
      priceCents: 100,
      usualCents: 149,
      pack: { amount: 500, unit: 'g', loose: false },
      packCount: 1,
      packText: '500-g-Becher',
      articleNo: '10000000001',
      hints: ['assorted', 'frozen'],
      fatPercent: 2,
      validFrom: '2030-03-04',
      validTo: '2030-03-09',
      validToAssumed: false,
      condition: 'none',
    });
  });

  it.each(['UVP', 'Statt', 'irgendwas'])('takes no crossed-out price labelled %j', (strikePriceLabel) =>
    expect(only({ strikePrice: 2, strikePriceLabel }).usualCents).toBeNull(),
  );

  it('takes the base price of several varieties as a range', () => {
    const basePrice = [
      { basePriceValue: 2, basePriceScale: 'kg' },
      { basePriceValue: 2.5, basePriceScale: 'kg' },
    ];
    expect(only({ salesUnit: '450-g-Becher', basePrice }).pack?.amount).toBe(450);
    expect(only({ salesUnit: '250-g-Becher', basePrice }).pack).toBeNull();
  });

  it('uses a drained weight in grams, and none of several', () => {
    const jar = {
      salesUnit: '580-ml-Glas',
      isDrainedWeight: true,
      basePrice: [{ basePriceValue: 4, basePriceScale: 'kg (ATG)' }],
    };
    expect(only({ ...jar, drainedWeightValue: 250, drainedWeightUnit: 'g' }).pack?.amount).toBe(250);
    expect(only({ ...jar, drainedWeightValue: 250, drainedWeightUnit: 'g oder 300 g' }).pack).toBeNull();
  });

  it('gives a jar no pack where the mark of the drained weight is gone', () => {
    const offer = only({
      salesUnit: '580-ml-Glas',
      drainedWeightValue: 250,
      drainedWeightUnit: 'g',
      basePrice: [{ basePriceValue: 4, basePriceScale: 'kg (ATG)' }],
    });
    expect(offer.pack).toBeNull();
    expect(only({ salesUnit: '425-g-Dose', basePrice: [] }).pack).toBeNull();
  });

  it('leaves out and counts a price with a condition', () => {
    const html = aldiPage('current', [day([aldiProduct()])]).replace(
      '\\"priceValue\\":1,\\"basePrice\\":[{\\"basePriceValue\\":2,\\"basePriceScale\\":\\"kg\\"}],\\"validFromLocalDate',
      '\\"priceValue\\":1,\\"priceTagLabels\\":{\\"promoText1\\":\\"3 für 2\\"},\\"validFromLocalDate',
    );
    expect(readAldi(html, 'current', TODAY)).toMatchObject({ offers: [], unreadDeals: 1 });
  });

  it('counts a product without a price', () => {
    expect(read(aldiProduct({ price: 0 }))).toMatchObject({ offers: [], noPrice: 1, food: 1 });
  });

  it('leaves out recalls, what is not available and ids without a product', () => {
    const html = aldiPage('current', [
      day([
        aldiProduct(),
        aldiProduct({ objectID: '2', isRecall: true }),
        aldiProduct({ objectID: '3', isAvailable: false }),
      ]),
    ]).replace('[\\"10000000001\\",', '[\\"999\\",\\"10000000001\\",');
    const result = readAldi(html, 'current', TODAY);
    expect([result.seen, result.food, result.offers.length]).toEqual([1, 1, 1]);
  });

  it.each<[string, Partial<AldiProduct>]>([
    ['pack text of 60 kg', { salesUnit: '60-kg-Sack', basePrice: [] }],
    ['a price above 500 euros', { price: 501, basePrice: [] }],
    ['a long article number', { objectID: '1'.repeat(200) }],
    ['no name', { name: '' }],
  ])('drops only the product with %s', (_, changes) => {
    const result = read(aldiProduct(), aldiProduct({ objectID: '2', ...changes }));
    expect([result.offers.length, result.badItems]).toEqual([1, 1]);
  });

  it('reads a product in two sections once', () => {
    const product = aldiProduct();
    const html = aldiPage('current', [
      day([product]),
      day([product], undefined, undefined, 'Wochen-Angebote'),
    ]);
    expect(readAldi(html, 'current', TODAY)).toMatchObject({ seen: 1, food: 1, offers: [{}] });
  });

  it('counts a food section without products', () => {
    const html = aldiPage('current', [
      day([aldiProduct()]),
      day([], undefined, undefined, 'Snacks & Süßes'),
      day([], undefined, undefined, 'Küche'),
    ]);
    expect(readAldi(html, 'current', TODAY).emptyFood).toBe(1);
  });

  it('gives a product on two days two offers', () => {
    const product = aldiProduct();
    const html = aldiPage('current', [
      day([product], '2030-03-04', '2030-03-06'),
      day([product], '2030-03-07', '2030-03-09'),
    ]);
    const result = readAldi(html, 'current', TODAY);
    expect(result.offers.map((o) => [o.validFrom, o.validTo])).toEqual([
      ['2030-03-04', '2030-03-06'],
      ['2030-03-07', '2030-03-09'],
    ]);
    expect(result.food).toBe(1);
  });
});

describe('dates', () => {
  const on = (item: Partial<AldiProduct>, start: string, end: string, today = TODAY) =>
    readAldi(aldiPage('current', [day([aldiProduct(item)], start, end)]), 'current', today);

  it('ends an item on Wednesday though its section runs to Saturday', () => {
    const [offer] = on({ validUntil: '2030-03-06' }, '2030-03-04', '2030-03-09').offers;
    expect(validOn(offer!, '2030-03-06')).toBe(true);
    expect(validOn(offer!, '2030-03-07')).toBe(false);
    expect(validOn(offer!, '2030-03-11')).toBe(false);
    // the new page lists it again: a new offer with the new section's dates
    const [next] = on({ validUntil: '2030-03-06' }, '2030-03-11', '2030-03-16', '2030-03-11').offers;
    expect(next).toBeUndefined();
    const [relisted] = on({ validUntil: '2030-03-13' }, '2030-03-11', '2030-03-16', '2030-03-11').offers;
    expect(relisted!.id).not.toBe(offer!.id);
    expect(validOn(relisted!, '2030-03-11')).toBe(true);
  });

  it('takes the end of the section where the item says later', () => {
    const [offer] = on({ validUntil: '2030-03-13' }, '2030-03-04', '2030-03-09').offers;
    expect([offer!.validTo, offer!.validToAssumed]).toEqual(['2030-03-09', false]);
    expect(validOn(offer!, '2030-03-11')).toBe(false);
  });

  it('repairs an item dated a year too early', () => {
    const [offer] = on({ validFrom: '2029-03-04' }, '2030-03-04', '2030-03-09').offers;
    expect([offer!.validFrom, offer!.validTo]).toEqual(['2030-03-04', '2030-03-09']);
  });

  it('limits an item dated a year too late by its section', () => {
    expect(on({ validUntil: '2031-03-09' }, '2030-03-04', '2030-03-09').offers[0]!.validTo).toBe(
      '2030-03-09',
    );
  });

  it.each<[string, string, string]>([
    ['neither end', '', ''],
    ['no end of the item', '', '2030-03-09'],
    ['no end of the section', '2030-03-13', ''],
  ])('assumes only the first day, and marks it, with %s', (_, validUntil, sectionEnd) => {
    const [offer] = on({ validUntil }, '2030-03-04', sectionEnd).offers;
    expect([offer!.validTo, offer!.validToAssumed]).toEqual(['2030-03-04', true]);
  });

  it('counts a weekend offer on Saturday only', () => {
    const [offer] = on({ validFrom: '2030-03-09' }, '2030-03-04', '2030-03-09').offers;
    expect(['2030-03-08', '2030-03-09', '2030-03-10'].map((d) => validOn(offer!, d))).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('runs over the turn of the year and the change of summer time', () => {
    const newYear = on(
      { validFrom: '2030-12-30', validUntil: '2031-01-04' },
      '2030-12-30',
      '2031-01-04',
      '2031-01-02',
    );
    expect(newYear.offers[0]).toMatchObject({ validFrom: '2030-12-30', validTo: '2031-01-04' });
    const autumn = on({ validFrom: '2030-10-21', validUntil: '' }, '2030-10-21', '', '2030-10-27');
    expect(autumn.offers[0]!.validTo).toBe('2030-10-21');
  });
});

describe('the whole page', () => {
  const html = aldiPage('current', [day([aldiProduct()])]);

  it('wants the week that was asked for', () => {
    expect(() => readAldi(html, 'next', TODAY)).toThrow(new ReadError('wrongWeek'));
  });

  it.each<[string, string]>([
    ['an empty page', ''],
    ['no data block', '<html></html>'],
    ['cut-off JSON', html.slice(0, -100) + '</script>'],
    ['a renamed field', html.replace('"apiData"', '"data2"')],
    ['no offer entry', html.replace('OFFER_GET', 'OTHER_GET')],
    ['renamed products', html.replace('algoliaDataMap', 'products')],
    ['renamed blocks', html.replace('\\"content\\"', '\\"blocks\\"')],
  ])('does not read %s as no offers', (_, page) => {
    expect(() => readAldi(page, 'current', TODAY)).toThrow(new ReadError('noData'));
  });
});
