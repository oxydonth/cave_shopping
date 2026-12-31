// Runs by itself once src/logic is there: the stand-ins and WP4 give the same answers.
import { describe, expect, it } from 'vitest';
import { ingredients, recipes, people } from '../fake/data.ts';
import { makeWeek } from '../fake/week.ts';
import * as mine from './logic.ts';

type Module = Record<string, (...args: never[]) => unknown>;
const files = import.meta.glob<Module>('../../logic/{nutrition,fit,plate,holidays,stock,packs}.ts', {
  eager: true,
});
const theirs = Object.assign({}, ...Object.values(files)) as typeof mine;

/** The value, or that it threw. */
const run = (fn: () => unknown) => {
  try {
    // The order of additions may differ in the last digits.
    const rounded = JSON.stringify(fn(), (_, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v));
    return { value: rounded };
  } catch (error) {
    return { threw: (error as Error).constructor.name };
  }
};
const both = (call: (logic: typeof mine) => unknown) =>
  expect(run(() => call(mine))).toEqual(run(() => call(theirs)));

describe.skipIf(Object.keys(files).length === 0)('parity with src/logic', () => {
  const plan = makeWeek('p', '2027-01-03', '2027-01-02');
  plan.guests = [{ date: '2027-01-06', slot: 'dinner', batchId: 'p-3-dinner', servings: 1 }];
  plan.meals = plan.meals.map((m, n) => (n % 7 === 0 ? { ...m, without: ['walnuts', 'radish'] } : m));
  const eggs = new Map(ingredients).set('egg', {
    ...ingredients.get('egg')!,
    gramsPerPiece: 60,
    pieceStep: 1,
    edibleShare: 0.9,
  });

  it('amounts and calories', () => {
    for (const batch of plan.batches) both((l) => l.itemsForBatch(plan, batch.id, recipes, eggs));
    for (const meal of plan.meals) both((l) => l.mealNutrition(plan, l.mealKey(meal), recipes, eggs, people));
    for (const recipe of recipes.values()) both((l) => l.batchItems(recipe, 1.3, eggs));
    both((l) => l.itemsForBatch(plan, 'gone', recipes, eggs));
    both((l) => l.mealNutrition(plan, 'gone', recipes, eggs, people));
  });

  it('fit and plates', () => {
    const picky = {
      ...people[0]!,
      excludedLabels: ['nuts' as const],
      avoids: [{ what: { family: 'onion' }, when: 'always' as const }],
    };
    for (const recipe of recipes.values())
      for (const person of [...people, picky]) both((l) => l.fitFor(recipe, person, ingredients));
    const shares = [
      { mealKey: 'a', share: 0.3 },
      { mealKey: 'b', share: 0.2 },
    ];
    for (const net of [1000, 0, -1]) both((l) => l.plateGrams(net, shares));
    both((l) => l.plateGrams(100, [{ mealKey: 'a', share: 1.5 }]));
  });

  it('shop days, three years in every region', () => {
    for (const region of [null, 'BW', 'BY', 'BE', 'SN', 'TH', 'NW'])
      for (let day = 0; day < 1100; day++) both((l) => l.shopOpen(mine.addDays('2026-01-01', day), region));
  });

  // Not `allocate`: the stand-in ignores freshness and the freezer on purpose.
  it('packs', () => {
    const wanted = [1, 200, 701, 1999].map((grams) => ({
      ingredientId: 'rice',
      grams,
      firstUse: '2027-01-04',
    }));
    both(
      (l) =>
        l.toPacks(wanted, () => [{ grams: 500 }, { grams: 1000 }, { grams: 125 }], {
          ingredients,
          shoppingDay: '2027-01-02',
        }).items,
    );
  });
});
