import { describe, expect, it } from 'vitest';
import { checkHealth } from './health.ts';
import type { ReadOffer } from './offer.ts';
import { readPenny } from './penny.ts';
import { coverage } from './schedule.ts';
import { pennyPage, pennyProduct, type PennyProduct } from './testing/pages.ts';

const TODAY = '2030-03-06';
const page = (products: PennyProduct[], name = 'Kühlregal') => pennyPage([{ name, products }]);
const read = (...products: PennyProduct[]) => readPenny(page(products), TODAY);
const only = (changes: Partial<PennyProduct>): ReadOffer => {
  const { offers } = read(pennyProduct(changes));
  expect(offers).toHaveLength(1);
  return offers[0]!;
};
const at = (slug: string) => `https://shop.test/angebote/kuehlregal/${slug}`;

describe('readPenny', () => {
  it('reads one offer', () => {
    expect(only({})).toEqual({
      id: expect.any(String),
      chain: 'penny',
      title: 'Testjoghurt',
      brand: 'MUSTERHOF',
      priceCents: 100,
      usualCents: null,
      pack: { amount: 500, unit: 'g', loose: false },
      packCount: 1,
      packText: 'je 500 g (1 kg = 2.00)',
      articleNo: expect.stringMatching(/^p[0-9a-f]{16}$/),
      hints: [],
      validFrom: '2030-03-04',
      validTo: '2030-03-09',
      validToAssumed: false,
      condition: 'none',
    });
  });

  it('takes a price with the app as one for the app only', () => {
    expect(only({ condition: 'Nur mit App' }).condition).toBe('app');
  });

  it('keeps the normal and the app price of one product apart', () => {
    const { offers } = read(pennyProduct(), pennyProduct({ price: '0.80', condition: 'Nur mit App' }));
    expect(offers.map((o) => [o.condition, o.priceCents])).toEqual([
      ['none', 100],
      ['app', 80],
    ]);
    expect(offers[0]!.articleNo).toBe(offers[1]!.articleNo);
    expect(offers[0]!.id).not.toBe(offers[1]!.id);
  });

  it.each(['Nur mit Gutschein', 'ab 2 Stück mit App', 'x'.repeat(200)])(
    'takes no price under a condition that is not known: %s',
    (condition) => {
      expect(read(pennyProduct({ condition }))).toMatchObject({ offers: [], unreadDeals: 1 });
    },
  );

  it('takes no price for a text that names several packs', () => {
    const result = read(pennyProduct({ description: '2 für 1, je 500 g' }));
    expect(result).toMatchObject({ offers: [], unreadDeals: 1 });
  });

  it.each<[string, object]>([
    ['je 1 I', { amount: 1000, unit: 'ml' }],
    ['je 0,75 l (1 l = 1.33)', { amount: 750, unit: 'ml' }],
    ['z. B. 900 g', { amount: 900, unit: 'g', loose: true }],
    ['je 4 x 100 g (1 kg = 2.50)', { amount: 400, unit: 'g' }],
  ])('reads the pack of %s', (description, pack) => {
    expect(only({ description }).pack).toMatchObject(pack);
  });

  it('gives no pack where the base price says otherwise, as for a drained weight', () => {
    expect(only({ description: 'je 500 g (1 kg = 5.00)' }).pack).toBeNull();
    expect(only({ description: 'je 500 g, Abtropfgewicht 300 g' }).pack).toBeNull();
  });

  it('leaves a name without a brand whole and reads hints', () => {
    const offer = only({ name: 'Frisches Schweine\u00adfilet' });
    expect(offer.title).toBe('Frisches Schweinefilet');
    expect(offer).not.toHaveProperty('brand');
    expect(offer.hints).toEqual(['pork']);
  });

  it.each([
    ['2030-03-07', '2030-03-09'],
    ['2030-03-09', '2030-03-07'],
  ])('takes the earlier of two ends, %s and %s', (validThrough, priceValidUntil) => {
    expect(only({ validThrough, priceValidUntil }).validTo).toBe('2030-03-07');
  });

  it('takes the first day only where no end is stated', () => {
    expect(only({ validThrough: undefined, validFrom: TODAY })).toMatchObject({
      validTo: TODAY,
      validToAssumed: true,
    });
  });

  it('leaves out what was over before this week and keeps next week', () => {
    const { offers, badItems } = read(
      pennyProduct({ url: at('alt'), validFrom: '2030-02-25', validThrough: '2030-03-02' }),
      pennyProduct({ url: at('neu'), validFrom: '2030-03-11', validThrough: '2030-03-16' }),
    );
    expect(offers.map((o) => o.validFrom)).toEqual(['2030-03-11']);
    expect(badItems).toBe(0);
  });

  it('counts a product once that stands in two sections, and drops one stated in two ways', () => {
    const twice = pennyPage([
      { name: 'Top Angebote', products: [pennyProduct()] },
      { name: 'Kühlregal', products: [pennyProduct()] },
    ]);
    expect(readPenny(twice, TODAY)).toMatchObject({ seen: 1, food: 1, badItems: 0 });
    expect(read(pennyProduct(), pennyProduct({ price: '0.90' }))).toMatchObject({ offers: [], badItems: 1 });
  });

  it.each<[string, Partial<PennyProduct>, string]>([
    ['no price', { price: undefined }, 'noPrice'],
    ['a price in words', { price: 'gratis' }, 'badItems'],
    ['a name that is too long', { name: 'x'.repeat(121) }, 'badItems'],
    ['a text that is too long', { description: 'x'.repeat(121) }, 'badItems'],
    ['no address', { url: '' }, 'badItems'],
    ['an end before the start', { validThrough: '2030-03-04', validFrom: '2030-03-05' }, 'badItems'],
  ])('drops an offer with %s', (_, changes, counted) => {
    const result = read(pennyProduct(changes));
    expect(result.offers).toHaveLength(0);
    if (counted === 'noPrice') expect(result.noPrice).toBe(1);
    else expect(result.badItems + result.seen - result.food).toBeGreaterThan(0);
  });

  it.each<[string, string, string, number]>([
    ['a gadget among other things', 'Kochen & Backen', 'je Stück', 0],
    ['fireworks', 'Feuerwerk', 'je Packung', 0],
    ['something weighed in a mixed section', 'Top Angebote', 'je 500 g', 1],
    ['something weighed in the drugstore', 'Drogerie & Haushalt', 'je 500 g', 0],
    ['something by the piece in a food section', 'Obst & Gemüse', 'je Packung', 1],
  ])('food filter: %s', (_, section, description, food) => {
    const html = page([pennyProduct({ name: 'Testware', description })], section);
    expect(readPenny(html, TODAY).food).toBe(food);
  });

  it('counts an empty food section', () => {
    const html = pennyPage([{ name: 'Fleisch & Wurst', products: [] }]);
    expect(readPenny(html, TODAY).emptyFood).toBe(1);
  });

  it.each<[string, string]>([
    ['an empty page', ''],
    ['a page without a catalog', '<script type="application/ld+json">{"@graph":[]}</script>'],
    ['a block that is cut off', '<script type="application/ld+json">{"@graph":['],
    ['a block that is no data', '<script type="application/ld+json">{</script>'],
  ])('refuses %s', (_, html) => expect(() => readPenny(html, TODAY)).toThrow('noData'));

  it('is never complete, since no store was chosen', () => {
    const products = Array.from({ length: 60 }, (_, i) => pennyProduct({ url: at(`ware-${i}`) }));
    const next = pennyProduct({ url: at('spaeter'), validFrom: '2030-03-11', validThrough: '2030-03-16' });
    const result = read(...products, next);
    expect(checkHealth(result, { foodCounts: [60, 60], today: TODAY, week: 'current' })).toEqual({
      reason: null,
      thin: false,
    });
    const rows = coverage({ ...result, chain: 'penny', week: 'current', checkedAt: 'x' }, false, TODAY);
    expect(new Set(rows.map((r) => r.status))).toEqual(new Set(['partial']));
    expect(rows.map((r) => r.validOn)).toContain('2030-03-11');
  });
});
