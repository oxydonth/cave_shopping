import { describe, expect, it } from 'vitest';
import { itemsForBatch } from './nutrition.ts';
import { plateGrams } from './plate.ts';
import { FOODS, batch, dish, meal, recipeMap, week } from './test/mini.ts';

describe('plateGrams', () => {
  it('divides two pots with their own weights', () => {
    const shares = [
      { mealKey: 'a', share: 0.45 },
      { mealKey: 'b', share: 0.3 },
      { mealKey: 'c', share: 0.25 },
    ];
    const rice = plateGrams(820, shares);
    expect(rice.a).toBeCloseTo(369, 9);
    expect(rice.b).toBeCloseTo(246, 9);
    expect(rice.c).toBeCloseTo(205, 9);
    const stew = plateGrams(1460, shares);
    expect(stew.a).toBeCloseTo(657, 9);
    expect(stew.b).toBeCloseTo(438, 9);
    expect(stew.c).toBeCloseTo(365, 9);
  });

  it('never gives more than the pot holds', () => {
    const plates = plateGrams(1000, [
      { mealKey: 'a', share: 0.5 },
      { mealKey: 'b', share: 0.49 },
    ]);
    expect(Object.values(plates).reduce((x, y) => x + y)).toBeLessThanOrEqual(1000);
  });

  it.each([
    [0, [{ mealKey: 'a', share: 1 }]],
    [-20, [{ mealKey: 'a', share: 1 }]],
    [NaN, [{ mealKey: 'a', share: 1 }]],
    [500, [{ mealKey: 'a', share: -0.1 }]],
    [500, [{ mealKey: 'a', share: NaN }]],
    [
      500,
      [
        { mealKey: 'a', share: 0.6 },
        { mealKey: 'b', share: 0.41 },
      ],
    ],
  ])('refuses %f g with %j', (grams, shares) => {
    expect(() => plateGrams(grams, shares)).toThrow(RangeError);
  });

  it('is not for items added on the plate: those are in no group', () => {
    const recipes = recipeMap(
      dish(
        'd',
        ['dinner'],
        [
          ['rice', 200, '', 'rice'],
          ['radish', 100, 'rp'],
        ],
      ),
    );
    const plan = week([batch('b', 'd', 1, 0)], [meal('person-a', 0, 'dinner', 'b', 1)]);
    const [rice, radish] = itemsForBatch(plan, 'b', recipes, FOODS);
    expect(rice).toMatchObject({ group: 'rice' });
    expect(rice!.plate).toBeUndefined();
    expect(radish!.plate).toEqual([{ mealKey: 'person-a|2027-01-10|dinner', grams: 100 }]);
  });
});
