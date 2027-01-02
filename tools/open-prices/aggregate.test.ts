import { describe, expect, it } from 'vitest';
import { ingredients } from '../../src/data/ingredients/index.ts';
import { openPrices } from '../../src/prices/open/index.ts';
import { aggregate, CATEGORY_FOODS, productFits, type Seen } from './aggregate.ts';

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
  it('takes the middle price over all shops and of our shops the last', () => {
    const [food, ...rest] = aggregate([
      seen(),
      seen({ date: '2030-01-01', centsPerKg: 110, priceCents: 110 }),
      seen({ chain: 'Somewhere', date: '2030-04-01', centsPerKg: 300, priceCents: 300 }),
    ]);
    expect(rest).toEqual([]);
    expect(food).toEqual({
      ingredientId: 'banana',
      centsPerKg: 150,
      count: 3,
      newest: '2030-04-01',
      shops: { lidl: { priceCents: 150, packGrams: 1000, loose: true, seenOn: '2030-03-01' } },
    });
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
    expect(openPrices.length).toBeGreaterThan(30);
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
