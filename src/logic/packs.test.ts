import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Need } from '../domain/types.ts';
import { choosePacks, packsTotal, toPacks } from './packs.ts';
import { FOODS, day } from './test/mini.ts';

const sizes = (...grams: number[]) => grams.map((g) => ({ grams: g }));
const need = (ingredientId: string, grams: number, more: Partial<Need> = {}): Need => ({
  ingredientId,
  grams,
  firstUse: day(0),
  ...more,
});
const ctx = { ingredients: FOODS, shoppingDay: day(-1) };

describe('choosePacks', () => {
  it.each([
    [500, [500, 1000], [[500, 1]]],
    [505, [500], [[500, 2]]],
    [1000, [500, 1000], [[1000, 1]]],
    [
      1200,
      [500, 800],
      [
        [800, 1],
        [500, 1],
      ],
    ],
    // 900 = 2 x 450 weighs less than 1000 + nothing; 950 needs 1000.
    [900, [450, 1000], [[450, 2]]],
    [950, [450, 1000], [[1000, 1]]],
    [0, [500], []],
    [500.0000001, [500], [[500, 1]]],
    [123.4, [], [[124, 1]]],
  ] as [number, number[], number[][]][])('%f g from %j', (grams, from, expected) => {
    expect(choosePacks(grams, sizes(...from)).map((pack) => [pack.grams, pack.count])).toEqual(expected);
  });

  it('equals a full search: least grams, then fewest packs', async () => {
    const reference = (grams: number, from: number[]) => {
      // Fewest packs for every reachable total.
      const packs = new Map([[0, 0]]);
      for (let total = 0; total <= grams + Math.max(...from); total++) {
        const least = Math.min(...from.map((size) => packs.get(total - size) ?? Infinity)) + 1;
        if (total > 0 && least < Infinity) packs.set(total, least);
        if (total >= grams && packs.has(total)) return [total, packs.get(total)];
      }
      return null;
    };
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1200 }),
        fc.uniqueArray(fc.integer({ min: 15, max: 600 }), { minLength: 1, maxLength: 3 }),
        (grams, from) => {
          const packs = choosePacks(grams, sizes(...from));
          expect([packsTotal(packs), packs.reduce((sum, pack) => sum + pack.count, 0)]).toEqual(
            reference(grams, from),
          );
        },
      ),
      { numRuns: 1000, seed: 1 },
    );
  });
});

describe('toPacks', () => {
  it('writes one row per need and says what is left', () => {
    const { items, leftovers } = toPacks([need('mince', 505, { firstUse: day(0) })], () => null, ctx);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      ingredientId: 'mince',
      packs: [{ grams: 800, count: 1 }],
      list: 'week',
      neededGrams: 505,
      checked: false,
      part: 1,
      chain: null,
    });
    // 505 g: 800 is less than 2 x 400? No, both weigh 800, so the single pack. Closed until day 0,
    // opened until day 1.
    expect(leftovers).toEqual([
      expect.objectContaining({
        ingredientId: 'mince',
        grams: 295,
        opened: true,
        useBy: day(0),
        place: 'fridge',
        level: 'exact',
      }),
    ]);
  });

  it('counts what the dishes use, not what had to be bought for them', () => {
    // Three packs of milk because of the dates, 600 g used.
    const { items, leftovers } = toPacks([need('milk', 3000, { usedGrams: 600 })], () => null, ctx);
    expect(items[0]!.packs).toEqual([{ grams: 1000, count: 3 }]);
    expect(leftovers[0]).toMatchObject({ grams: 2400, opened: true, useBy: day(4) });
  });

  it('takes the packs of a shop, and the usual ones without', () => {
    const packsFor = (id: string) => (id === 'rice' ? sizes(300) : []);
    const { items } = toPacks([need('rice', 500), need('oats', 200)], packsFor, ctx);
    expect(items.map((item) => item.packs)).toEqual([[{ grams: 300, count: 2 }], [{ grams: 500, count: 1 }]]);
  });

  it('rounds loose goods up to whole pieces', () => {
    const { items, leftovers } = toPacks([need('carrot', 250)], () => null, ctx);
    expect(items[0]!.packs).toEqual([{ grams: 100, count: 3 }]);
    expect(leftovers[0]).toMatchObject({ grams: 50, opened: false, useBy: day(20) });
  });

  it('puts only a refill on the stock-up list', () => {
    const { items } = toPacks(
      [need('saffron', 0.2), need('saffron', 0.1, { refill: true })],
      () => null,
      ctx,
    );
    expect(items.map((item) => [item.list, item.packs[0]!.count])).toEqual([
      ['week', 1],
      ['stockUp', 1],
    ]);
    expect(new Set(items.map((item) => item.id)).size).toBe(2);
  });
});
