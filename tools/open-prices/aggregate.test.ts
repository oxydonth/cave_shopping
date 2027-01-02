import { describe, expect, it } from 'vitest';
import { ingredients } from '../../src/data/ingredients/index.ts';
import { openPrices } from '../../src/prices/open/index.ts';
import { aggregate, CATEGORY_FOODS, productFits, seenIn, type Row, type Seen } from './aggregate.ts';

const seen = (changes: Partial<Seen> = {}): Seen => ({
  id: 'banana',
  chain: 'Lidl',
  date: '2030-03-01',
  centsPerKg: 150,
  priceCents: 150,
  packGrams: 1000,
  loose: true,
  ...changes,
});

describe('summing up reported prices', () => {
  const of = (...values: number[]) =>
    values.map((cents, at) => seen({ date: `2030-01-0${at + 1}`, centsPerKg: cents, priceCents: cents }));

  it('takes the middle price over all shops, of two middle ones the mean', () => {
    const [food] = aggregate(of(100, 110, 130, 140));
    expect(food).toMatchObject({ centsPerKg: 120, count: 4, newest: '2030-01-04' });
  });

  it('says nothing of a food with fewer than three reports', () => {
    expect(aggregate(of(100, 110))).toEqual([]);
    expect(aggregate(of(100, 110, 500))).toEqual([]);
  });

  it('leaves out a row far from the middle', () => {
    expect(aggregate(of(100, 100, 110, 300))[0]).toMatchObject({ centsPerKg: 100, count: 3 });
  });

  it('takes of a shop the newest, of one day the cheapest', () => {
    const day = { date: '2030-02-01' };
    const [food] = aggregate([
      ...of(100, 100, 100),
      seen({ ...day, centsPerKg: 130, priceCents: 130 }),
      seen({ ...day, centsPerKg: 110, priceCents: 110 }),
    ]);
    expect(food!.shops.lidl).toMatchObject({ priceCents: 110, seenOn: '2030-02-01' });
  });

  it('does not believe a shop’s newest report that strays, nor an older one instead', () => {
    const far = seen({ date: '2030-02-01', centsPerKg: 170, priceCents: 170 });
    expect(aggregate([...of(100, 100, 100), far])[0]!.shops).toEqual({});
  });

  const row = (changes: Partial<Row> = {}): Row => ({
    type: 'CATEGORY',
    product_name: null,
    product_product_name: null,
    product_quantity: null,
    product_categories_tags: null,
    category_tag: 'en:bananas',
    labels_tags: null,
    price: '1.50',
    price_per: 'KILOGRAM',
    date: '2030-01-01',
    duplicate_of: null,
    location_osm_brand: 'Lidl',
    ...changes,
  });

  const product = (title: string, quantity: string, tag: string, price = 1) =>
    row({
      type: 'PRODUCT',
      category_tag: null,
      product_name: title,
      product_quantity: quantity,
      product_categories_tags: [tag],
      price,
    });

  it('reads a row of fresh food and of a product', () => {
    expect(seenIn(row())).toMatchObject({ id: 'banana', centsPerKg: 150, loose: true });
    expect(seenIn(product('Spaghetti', '500g', 'en:spaghetti'))).toMatchObject({
      id: 'spaghetti',
      centsPerKg: 200,
      packGrams: 500,
    });
  });

  it.each([
    ['a copy', row({ duplicate_of: 1 })],
    ['organic goods', row({ labels_tags: ['en:organic'] })],
    ['an organic shop', row({ location_osm_brand: 'Denns BioMarkt' })],
    ['a slip of the hand', row({ price: 90 })],
    ['egg pasta', product('Spaghetti', '500g', "it:Spaghetti all'uovo")],
    ['cured ham as bacon', product('Schinken-Speck', '100g', 'en:bacon', 2)],
    ['corn that may be in no tin', product('Zuckermais', '400g', 'en:sweet-corn', 2)],
  ])('takes nothing from %s', (_, one) => {
    expect(seenIn(one)).toBeNull();
  });

  it('names only foods of ours by category', () => {
    for (const id of Object.values(CATEGORY_FOODS)) expect(ingredients.has(id), id).toBe(true);
  });

  it('believes a product’s name only where a category says the same', () => {
    expect(productFits('banana', ['en:banana-nectars'])).toBe(false);
    expect(productFits('chicken-breast', ['en:chickens'])).toBe(false);
    expect(productFits('spaghetti', [])).toBe(false);
    expect(productFits('tomato', ['en:cherry-tomatoes'])).toBe(false);
    expect(productFits('spaghetti', ['en:spaghetti'])).toBe(true);
    expect(productFits('oat-drink', ['en:plant-based-milk', 'en:oat-based-drinks'])).toBe(true);
  });
});

describe('the summed up prices in the repo', () => {
  it('holds our foods, prices and days, and nothing else', () => {
    expect(openPrices.length).toBeGreaterThan(15);
    expect(openPrices.filter((food) => food.count < 3)).toEqual([]);
    for (const food of openPrices) {
      expect(ingredients.has(food.ingredientId), food.ingredientId).toBe(true);
      expect(Object.keys(food).sort()).toEqual(['centsPerKg', 'count', 'ingredientId', 'newest', 'shops']);
      expect(food.centsPerKg).toBeGreaterThan(0);
      expect(food.newest).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const shop of Object.values(food.shops))
        expect(Object.keys(shop).sort()).toEqual(['loose', 'packGrams', 'priceCents', 'seenOn']);
    }
  });
});
