import { describe, expect, it } from 'vitest';
import { readKaufland } from './kaufland.ts';
import { ReadError, type ReadOffer } from './offer.ts';
import { branchList, kauflandOffer, kauflandPage, type KauflandOffer } from './testing/pages.ts';

// 2030-03-04 is a Monday
const TODAY = '2030-03-06';
const FOOD = '03_Molkerei';

const page = (...offers: KauflandOffer[]) => kauflandPage([{ name: FOOD, offers }]);
const read = (...offers: KauflandOffer[]) => readKaufland(page(...offers), null, TODAY);
const only = (changes: Partial<KauflandOffer>): ReadOffer => {
  const { offers } = read(kauflandOffer(changes));
  expect(offers).toHaveLength(1);
  return offers[0]!;
};
const validOn = (offer: ReadOffer, day: string) => offer.validFrom <= day && day <= offer.validTo;
const numbered = (n: number, changes: Partial<KauflandOffer> = {}) =>
  kauflandOffer({ offerId: `TEST-${n}`, klNr: String(n).padStart(8, '0'), ...changes });

describe('fields', () => {
  it('maps a plain offer', () => {
    const offer = only({
      formattedOldPrice: '1.49',
      detailDescription: 'mild, 3,5 % Fett,&#x2028;versch. Sorten',
    });
    expect(offer).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      chain: 'kaufland',
      title: 'Testjoghurt',
      brand: 'Musterhof',
      priceCents: 100,
      usualCents: 149,
      pack: { amount: 500, unit: 'g', loose: false },
      packCount: 1,
      packText: 'je 500-g-Becher',
      articleNo: '00000001',
      hints: ['assorted'],
      fatPercent: 3.5,
      validFrom: '2030-03-04',
      validTo: '2030-03-09',
      validToAssumed: false,
      condition: 'none',
    });
    expect(JSON.stringify(offer)).not.toContain('mild');
  });

  it('takes the title as the product where there is no second line', () => {
    const offer = only({ title: 'Testgurke', subtitle: '', unit: 'je Stück', basePrice: '' });
    expect(offer.title).toBe('Testgurke');
    expect(offer).not.toHaveProperty('brand');
  });

  it('decodes texts', () => {
    expect(only({ subtitle: 'K&#xE4;se &amp;\u0000 Co\nmild' }).title).toBe('Käse & Co mild');
  });

  it('leaves out an offer whose title is too long, and never cuts it', () => {
    const result = read(kauflandOffer({ subtitle: 'x'.repeat(121) }));
    expect(result).toMatchObject({ offers: [], badItems: 1 });
  });

  it.each(['UVP 1.49', 'UVP  1.49', 'statt 1.49', '0.99', '1.00'])(
    'takes no crossed-out price from %j',
    (formattedOldPrice) => expect(only({ formattedOldPrice }).usualCents).toBeNull(),
  );

  it('keeps an article number with an underscore in the allowed letters', () => {
    expect(only({ klNr: '00000001_00000002' }).articleNo).toBe('00000001-00000002');
  });

  it('keeps the offer and drops the pack where the base price disagrees', () => {
    const result = read(kauflandOffer({ basePrice: '(1 kg = 4.00)' }));
    expect(result.offers[0]!.pack).toBeNull();
    expect([result.noPack, result.baseChecked, result.baseAgreed]).toEqual([1, 1, 0]);
  });

  it('gives a jar or tin no pack where its base price is gone', () => {
    expect(only({ unit: 'je 425-g-Dose', basePrice: '' }).pack).toBeNull();
    expect(only({ unit: 'je 250-ml-Glas', basePrice: '(1 kg = 4.00)' }).pack).toBeNull();
  });

  it('uses the drained weight, and no pack where it cannot be read', () => {
    const jar = { unit: 'je 425-g-Glas', price: 1 };
    expect(only({ ...jar, basePrice: 'Abtropfgewicht 250 g (1 kg = 4.00)' }).pack?.amount).toBe(250);
    expect(only({ ...jar, basePrice: 'Abtropfgewicht ca. 250 g (1 kg = 2.35)' }).pack).toBeNull();
  });
});

describe('card and multi-buy prices', () => {
  const card = {
    loyaltyFormattedPrice: '0.80*',
    loyaltyFormattedOldPrice: '1.49',
    loyaltyBasePrice: '(1 kg = 1.60)',
  };

  it('adds a second offer for the card', () => {
    const { offers, baseAgreed } = read(kauflandOffer(card));
    expect(offers.map((o) => [o.condition, o.priceCents, o.usualCents])).toEqual([
      ['none', 100, null],
      ['card', 80, 149],
    ]);
    expect(new Set(offers.map((o) => o.id)).size).toBe(2);
    expect(baseAgreed).toBe(2);
  });

  it('gives only the card offer where the price is 0', () => {
    const { offers, noPrice } = read(kauflandOffer({ ...card, price: 0, basePrice: '' }));
    expect(offers.map((o) => o.condition)).toEqual(['card']);
    expect(noPrice).toBe(0);
  });

  it.each(['gratis', '0.80 mit App', '1.20*', '1.00*'])(
    'does not guess the card price %j',
    (loyaltyFormattedPrice) => {
      const result = read(kauflandOffer({ ...card, loyaltyFormattedPrice }));
      expect(result.offers.map((o) => o.condition)).toEqual(['none']);
      expect(result.unreadDeals).toBe(1);
    },
  );

  const deal = (bbyMessage: unknown, price = 3, changes: Partial<KauflandOffer> = {}) =>
    kauflandOffer({
      price,
      unit: 'je 250-g-Becher',
      basePrice: '(1 kg = 3.00)',
      bbyMessage: bbyMessage as string[],
      ...changes,
    });

  it('reads the total for several packs', () => {
    const [offer] = read(
      deal(['4 Stück', 'entspr. pro Becher 0.75'], 3, { formattedOldPrice: '4.76' }),
    ).offers;
    expect(offer).toMatchObject({
      condition: 'multiBuy',
      packCount: 4,
      priceCents: 300,
      usualCents: 476,
      pack: { amount: 250, unit: 'g' },
    });
  });

  it('counts the free packs', () => {
    const [offer] = read(deal(['5 + 1 gratis', 'entspr. pro Riegel 0.50'], 3, { basePrice: '' })).offers;
    expect(offer).toMatchObject({ condition: 'multiBuy', packCount: 6, priceCents: 300 });
  });

  it('drops the pack of a deal where the base price disagrees', () => {
    const [offer] = read(
      deal(['4 Stück', 'entspr. pro Becher 0.75'], 3, { basePrice: '(1 kg = 6.00)' }),
    ).offers;
    expect(offer!.pack).toBeNull();
  });

  it.each<[string, unknown]>([
    ['a plain text', '4 Stück'],
    ['an unknown first line', ['ab 4 Stück', 'entspr. pro Becher 0.75']],
    ['an unknown second line', ['4 Stück', 'je Becher 0.75']],
    ['one line', ['4 Stück']],
    ['a value that does not fit', ['4 Stück', 'entspr. pro Becher 0.77']],
    ['one pack', ['1 Stück', 'entspr. pro Becher 3.00']],
  ])('leaves out and counts a deal with %s', (_, message) => {
    const result = read(deal(message));
    expect(result.offers).toEqual([]);
    expect([result.unreadDeals, result.food]).toEqual([1, 1]);
  });

  it('does not take the total of a deal for one price when its message is gone', () => {
    const result = read(deal(undefined, 3, { bonusbuy: true }));
    expect([result.offers, result.unreadDeals]).toEqual([[], 1]);
    expect(read(kauflandOffer({ ...card, bonusbuy: true })).offers).toHaveLength(2);
  });

  it('leaves out a deal that comes with a card price', () => {
    const result = read(deal(['4 Stück', 'entspr. pro Becher 0.75'], 3, card));
    expect([result.offers, result.unreadDeals]).toEqual([[], 1]);
  });
});

describe('dates', () => {
  it('lets a weekend offer count on its days only', () => {
    const offer = only({ salesFrom: '2030-03-09', salesTo: '2030-03-09' });
    expect(['2030-03-08', '2030-03-09', '2030-03-10'].map((d) => validOn(offer, d))).toEqual([
      false,
      true,
      false,
    ]);
  });

  it.each<[string | undefined, string]>([
    ['2030-03-06', '2030-03-06'],
    ['2030-03-16', '2030-03-09'],
    ['2030-03-01', '2030-03-04'],
    [undefined, '2030-03-04'],
  ])('marks an assumed end where none is stated, beside the other end %s', (dateTo, end) => {
    const offer = only({ salesTo: '', ...(dateTo ? { dateTo } : {}) });
    expect([offer.validTo, offer.validToAssumed]).toEqual([end, true]);
  });

  it('runs over the turn of the year and the change of summer time', () => {
    const newYear = readKaufland(
      page(kauflandOffer({ salesFrom: '2030-12-30', salesTo: '2031-01-04' })),
      null,
      '2031-01-02',
    );
    expect(newYear.offers[0]).toMatchObject({ validFrom: '2030-12-30', validTo: '2031-01-04' });
    const spring = readKaufland(
      page(kauflandOffer({ salesFrom: '2030-03-25', salesTo: '', dateTo: '2030-03-30' })),
      null,
      '2030-03-31',
    );
    expect(spring.offers[0]!.validTo).toBe('2030-03-30');
  });

  it('leaves out offers that ended before this week', () => {
    expect(read(kauflandOffer({ salesFrom: '2030-02-25', salesTo: '2030-03-02' })).offers).toEqual([]);
  });

  it.each<[string, Partial<KauflandOffer>]>([
    ['reversed dates', { salesFrom: '2030-03-09', salesTo: '2030-03-04' }],
    ['a year-long offer', { salesTo: '2031-03-09' }],
    ['a date that does not exist', { salesTo: '2030-02-30' }],
    ['an end in words', { salesTo: 'Samstag' }],
    ['a price of 1e999', { price: Infinity }],
    ['a price as text', { price: '1.00' as unknown as number }],
    ['a price above 500 euros', { price: 501, basePrice: '' }],
    ['a pack above 50 kg', { unit: 'je 60-kg-Sack', basePrice: '' }],
    ['an article number of 200 characters', { klNr: '1'.repeat(200) }],
    ['no title', { title: '', subtitle: '' }],
  ])('drops only the item with %s', (_, changes) => {
    // written as text, so that 1e999 arrives as the parser reads it
    const bad = numbered(2, changes);
    const html = page(numbered(1), bad).replace('"price":null', '"price":1e999');
    const result = readKaufland(html, null, TODAY);
    expect(result.offers.map((o) => o.articleNo)).toEqual(['00000001']);
    expect(result.badItems).toBe(1);
  });

  it('counts an offer without any price', () => {
    const result = read(kauflandOffer({ price: 0 }));
    expect([result.offers, result.noPrice, result.food]).toEqual([[], 1, 1]);
  });
});

describe('the whole page', () => {
  it('reads one offer of several sections once, and the same rows twice', () => {
    const offer = kauflandOffer();
    const html = kauflandPage([
      { name: 'Vorwerbung', offers: [offer] },
      { name: FOOD, offers: [offer] },
      { name: '135_Knueller', offers: [offer] },
    ]);
    const result = readKaufland(html, null, TODAY);
    expect([result.seen, result.food, result.offers.length]).toEqual([1, 1, 1]);
    expect(readKaufland(html, null, TODAY)).toEqual(result);
  });

  it('drops an offer that the page states in two ways', () => {
    const html = kauflandPage([
      { name: FOOD, offers: [kauflandOffer()] },
      { name: '135_Knueller', offers: [kauflandOffer({ price: 2 })] },
    ]);
    expect(readKaufland(html, null, TODAY)).toMatchObject({ offers: [], badItems: 1 });
  });

  it('counts a food category without offers', () => {
    const html = kauflandPage([
      { name: FOOD, offers: [kauflandOffer()] },
      { name: '01a_Frischer_Fisch', offers: [] },
      { name: '11_Heim', offers: [] },
    ]);
    expect(readKaufland(html, null, TODAY).emptyFood).toBe(1);
  });

  it('leaves no half character in a text', () => {
    expect(only({ subtitle: 'Test&#xD800;joghurt &#x1F600;' }).title).toBe('Test\ufffdjoghurt \u{1F600}');
  });

  it('leaves out what is not food', () => {
    const html = kauflandPage([{ name: '09_Drogerie', offers: [kauflandOffer()] }]);
    expect(readKaufland(html, null, TODAY)).toMatchObject({ seen: 1, food: 0, offers: [] });
  });

  it.each<[string, string]>([
    ['an empty page', ''],
    ['no data block', '<html><body>Angebote</body></html>'],
    ['cut-off JSON', page(kauflandOffer()).slice(0, -80) + '</script>'],
    ['no end of the block', page(kauflandOffer()).replace('</script>', '')],
    ['a renamed step', page(kauflandOffer()).replace('"offerData"', '"offers2"')],
    ['renamed offers', page(kauflandOffer()).replace('"offers"', '"items"')],
  ])('does not read %s as no offers', (_, html) => {
    expect(() => readKaufland(html, null, TODAY)).toThrow(new ReadError('noData'));
  });
});

describe('the branch list', () => {
  const offers = Array.from({ length: 20 }, (_, i) => numbered(i + 1));

  it.each<[number, number]>([
    [20, 1],
    [19, 0.95],
    [16, 0.8],
    [10, 0.5],
  ])('keeps the %i offers that it holds', (held, share) => {
    const result = readKaufland(page(...offers), branchList(offers.slice(0, held)), TODAY);
    expect(result.branchMatched).toBe(share);
    expect(result.offers).toHaveLength(held);
    expect(result.food).toBe(20);
  });

  it('wants the days to overlap', () => {
    const other = offers.map((o) => ({ ...o, salesFrom: '2030-03-11', salesTo: '2030-03-16' }));
    const result = readKaufland(page(...offers), branchList(other), TODAY);
    expect([result.branchMatched, result.offers]).toEqual([0, []]);
  });

  it.each([null, '', '<html>', '{}', '[]', '[{"klNr":1}]'])('keeps all without a list: %j', (list) => {
    const result = readKaufland(page(...offers), list, TODAY);
    expect([result.branchMatched, result.offers.length]).toEqual([null, 20]);
  });
});
