// privacy: sample-data
// Every expected number here was worked out by hand from the round values in test/mini.ts.
import { describe, expect, it } from 'vitest';
import { batchItems, cookedGrams, itemsForBatch, mealNutrition, nutrition } from './nutrition.ts';
import { FOODS, batch, day, dish, guests, meal, person, recipeMap, week } from './test/mini.ts';
import { poolIngredients, poolRecipes } from './test/pool.ts';

const omelette = dish(
  'omelette',
  ['breakfast'],
  [
    ['egg', 110],
    ['oil', 10],
  ],
);
const guacamole = dish('guacamole', ['snack'], [['avocado', 150, 'r']]);
const pilaf = dish(
  'pilaf',
  ['dinner'],
  [
    ['rice', 150, '', 'rice'],
    ['mince', 250, '', 'main'],
    ['carrot', 100, '', 'main'],
    ['carrot', 80, 'rp'],
    ['yoghurt', 100, 'rp'],
  ],
);
const riceAndEggs = dish(
  'rice-and-eggs',
  ['dinner'],
  [
    ['rice', 200],
    ['egg', 213.6, 'p'],
  ],
);
const riceAndRadish = dish(
  'rice-and-radish',
  ['dinner'],
  [
    ['rice', 200],
    ['radish', 100, 'rp'],
  ],
);
const recipes = recipeMap(omelette, guacamole, pilaf, riceAndEggs, riceAndRadish);

describe('nutrition', () => {
  it('sums grams times values per 100 g', () => {
    // rice 150: 525, 10.5, 1.5, 117, 2.1; mince 250: 500, 50, 32.5; carrot 180: 72, 1.8, 0, 12.6, 5.4;
    // yoghurt 100: 60, 4, 3, 4
    const sum = nutrition(pilaf, 1, FOODS);
    expect(sum.kcal).toBeCloseTo(1157, 9);
    expect(sum.protein).toBeCloseTo(66.3, 9);
    expect(sum.fat).toBeCloseTo(37, 9);
    expect(sum.carbs).toBeCloseTo(133.6, 9);
    expect(sum.fibre).toBeCloseTo(7.5, 9);
  });

  it('keeps eggs whole and counts them without the shell', () => {
    // One egg: 60 g x 0.89 = 53.4 g. 110 g are 2.06 eggs, so 2: 106.8 g, 149.52 kcal; oil 10 g: 90 kcal.
    const [egg] = batchItems(omelette, 1, FOODS);
    expect(egg!.pieces).toBe(2);
    expect(egg!.grams).toBeCloseTo(106.8, 9);
    expect(nutrition(omelette, 1, FOODS).kcal).toBeCloseTo(239.52, 9);
    // 137.5 g are 2.57 eggs, so 3: 160.2 g, 224.28 kcal; oil 12.5 g: 112.5 kcal. Not 1.25 times as much.
    expect(nutrition(omelette, 1.25, FOODS).kcal).toBeCloseTo(336.78, 9);
    // Never less than one step.
    expect(batchItems(omelette, 0.1, FOODS)[0]!.pieces).toBe(1);
  });

  it('rounds avocados to halves', () => {
    // One avocado: 200 g x 0.75 = 150 g. 1.2 of them become 1: 240 kcal; 1.25 become 1.5: 360 kcal.
    expect(nutrition(guacamole, 1.2, FOODS).kcal).toBeCloseTo(240, 9);
    expect(batchItems(guacamole, 1.25, FOODS)[0]).toMatchObject({ pieces: 1.5, grams: 225, raw: true });
    expect(nutrition(guacamole, 1.25, FOODS).kcal).toBeCloseTo(360, 9);
  });

  it('never merges rows', () => {
    expect(batchItems(pilaf, 1, FOODS).map((item) => [item.ingredientId, item.plate, item.group])).toEqual([
      ['rice', undefined, 'rice'],
      ['mince', undefined, 'main'],
      ['carrot', undefined, 'main'],
      ['carrot', true, undefined],
      ['yoghurt', true, undefined],
    ]);
  });

  it('refuses an unknown food instead of counting nothing', () => {
    const odd = dish('odd', ['snack'], [['no-such-food', 100]]);
    expect(() => nutrition(odd, 1, FOODS)).toThrow('no-such-food');
  });
});

// Scale 2: rice 300, mince 500, carrot 200 cooked and 160 as sticks, yoghurt 200.
// The guest eats 1 serving of 4, so a quarter.
const dinner = week(
  [batch('b1', 'pilaf', 2, 0)],
  [
    meal('person-a', 0, 'dinner', 'b1', 0.4, ['carrot']),
    meal('person-b', 0, 'dinner', 'b1', 0.35, ['yoghurt']),
  ],
  [guests(0, 'dinner', 'b1', 1)],
);
const keyA = `person-a|${day(0)}|dinner`;
const keyB = `person-b|${day(0)}|dinner`;

describe('one person at one meal', () => {
  const people = [person('person-a')];

  it('counts what is left without the avoided item', () => {
    // A: rice 1050 + mince 1000 + cooked carrot 80 + yoghurt 120 = 2250 kcal, of which 0.4.
    const a = mealNutrition(dinner, keyA, recipes, FOODS, people);
    expect(a.kcal).toBeCloseTo(900, 9);
    expect(a.protein).toBeCloseTo(0.4 * (21 + 100 + 2 + 8), 9);
    // B: 1050 + 1000 + 80 + sticks 64 = 2194 kcal, of which 0.35.
    expect(mealNutrition(dinner, keyB, recipes, FOODS, people).kcal).toBeCloseTo(767.9, 9);
  });

  it('knows meals out, skipped and unknown ones', () => {
    const plan = week(
      [],
      [
        { personId: 'person-a', date: day(1), slot: 'lunch', kind: 'eatenOut', kcalAssumed: 700 },
        { personId: 'person-a', date: day(2), slot: 'lunch', kind: 'skipped' },
      ],
    );
    expect(mealNutrition(plan, `person-a|${day(1)}|lunch`, recipes, FOODS, people).kcal).toBe(700);
    expect(mealNutrition(plan, `person-a|${day(2)}|lunch`, recipes, FOODS, people).kcal).toBe(0);
    expect(() => mealNutrition(plan, `person-a|${day(3)}|lunch`, recipes, FOODS, people)).toThrow(RangeError);
  });

  it('counts a meal out without a usable estimate as an ordinary one, without the buffer', () => {
    // 3000 less 400 free, of which lunch has 0.3.
    const buffered = [person('person-a', { bufferKcal: 400 })];
    const out = (kcalAssumed?: number) =>
      week(
        [],
        [
          {
            personId: 'person-a',
            date: day(1),
            slot: 'lunch',
            kind: 'eatenOut',
            ...(kcalAssumed !== undefined && { kcalAssumed }),
          },
        ],
      );
    const kcal = (estimate?: number) =>
      mealNutrition(out(estimate), `person-a|${day(1)}|lunch`, recipes, FOODS, buffered).kcal;
    expect(kcal()).toBeCloseTo(780, 9);
    expect(kcal(NaN)).toBeCloseTo(780, 9);
    expect(kcal(0)).toBe(0);
    expect(() => mealNutrition(out(), `person-a|${day(1)}|lunch`, recipes, FOODS, [])).toThrow(RangeError);
  });

  it('stays the same for a past meal when the recipe loses its mark', () => {
    // Only the yoghurt is no longer marked: B still goes without it.
    const unmarked = {
      ...pilaf,
      items: pilaf.items.map((row) =>
        row.ingredientId === 'yoghurt'
          ? { ingredientId: 'yoghurt', grams: row.grams, raw: true as const }
          : row,
      ),
    };
    const changed = recipeMap(unmarked);
    expect(mealNutrition(dinner, keyB, changed, FOODS, people)).toEqual(
      mealNutrition(dinner, keyB, recipes, FOODS, people),
    );
    const grams = (all: typeof recipes) =>
      itemsForBatch(dinner, 'b1', all, FOODS).find((item) => item.ingredientId === 'yoghurt')!.grams;
    expect(grams(changed)).toBeCloseTo(130, 9);
    expect(grams(recipes)).toBeCloseTo(130, 9);
  });
});

describe('itemsForBatch', () => {
  it('leaves out what two people go without, never the guest', () => {
    const items = itemsForBatch(dinner, 'b1', recipes, FOODS);
    expect(items.map((item) => item.ingredientId)).toEqual(['rice', 'mince', 'carrot', 'carrot', 'yoghurt']);
    expect(items.slice(0, 3).map((item) => item.grams)).toEqual([300, 500, 200]);
    // Sticks: 160 x 0.6 = 96, of which B 56 and the guest 40.
    expect(items[3]!.grams).toBeCloseTo(96, 9);
    expect(items[3]!.plate!.map((portion) => portion.mealKey)).toEqual([keyB, `guests|${day(0)}|dinner`]);
    expect(items[3]!.plate!.map((portion) => Math.round(portion.grams * 1e6) / 1e6)).toEqual([56, 40]);
    // Yoghurt: 200 x 0.65 = 130, of which A 80 and the guest 50.
    expect(items[4]!.grams).toBeCloseTo(130, 9);
    expect(items[4]!.plate!.map((portion) => Math.round(portion.grams * 1e6) / 1e6)).toEqual([80, 50]);
  });

  it('rounds pieces up to whole ones', () => {
    // 4 eggs, one person of two eats them with a share of 0.55: 2.2 eggs, so 3 are cooked, 160.2 g.
    const plan = week(
      [batch('b1', 'rice-and-eggs', 1, 0)],
      [meal('person-a', 0, 'dinner', 'b1', 0.45, ['egg']), meal('person-b', 0, 'dinner', 'b1', 0.55)],
    );
    const egg = itemsForBatch(plan, 'b1', recipes, FOODS)[1]!;
    expect(egg.pieces).toBe(3);
    expect(egg.grams).toBeCloseTo(160.2, 9);
    expect(egg.plate).toHaveLength(1);
    expect(egg.plate![0]!.grams).toBeCloseTo(117.48, 9);
  });

  it('drops an item nobody takes, although a crumb of the batch is unassigned', () => {
    const plan = week(
      [batch('b1', 'rice-and-radish', 1, 0)],
      [
        meal('person-a', 0, 'dinner', 'b1', 0.5, ['radish']),
        meal('person-b', 0, 'dinner', 'b1', 0.49, ['radish']),
      ],
    );
    expect(itemsForBatch(plan, 'b1', recipes, FOODS).map((item) => item.ingredientId)).toEqual(['rice']);
  });

  it('expects the cooked weight of each pot', () => {
    // Rice 300 x 3; mince 500 x 0.8 + carrot 200. Sticks and yoghurt are in no pot.
    expect(cookedGrams(dinner, 'b1', recipes, FOODS)).toEqual([
      { group: 'rice', grams: 900 },
      { group: 'main', grams: 600 },
    ]);
  });
});

describe('the invented pool', () => {
  it('has 57 foods and 67 recipes that fit together', () => {
    expect(poolIngredients.size).toBe(57);
    expect(poolRecipes.size).toBe(67);
    for (const recipe of poolRecipes.values()) {
      expect(nutrition(recipe, 1, poolIngredients).kcal, recipe.id).toBeGreaterThan(200);
      for (const item of batchItems(recipe, 1, poolIngredients)) {
        const planned = recipe.items.find((row) => row.ingredientId === item.ingredientId)!;
        if (item.pieces !== undefined) expect(item.grams, recipe.id).toBeCloseTo(planned.grams, 6);
      }
    }
  });
});
