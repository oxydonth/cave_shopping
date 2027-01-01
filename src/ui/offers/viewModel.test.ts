import { describe, expect, it } from 'vitest';
import type { OptimiseInput, OptimiseResult, ShopOption } from '../../domain/types.ts';
import type { ShopReasons } from '../../optimiser/explain.ts';
import { inputKey, reasons, toRecommendation, usedFood } from './viewModel.ts';

const why = (patch: Partial<ShopReasons> = {}): ShopReasons => ({
  chains: ['shop-a'],
  against: ['shop-b'],
  foodCents: 0,
  spoilingCents: 0,
  tasteCents: 0,
  guessedCents: 0,
  errorCents: 0,
  isSure: false,
  estimatedShare: 0,
  guessed: [],
  notSold: [],
  ...patch,
});

describe('the reasons', () => {
  it('claim no saving that guessed prices could explain', () => {
    expect(reasons(why({ foodCents: 600, guessedCents: 400, errorCents: 199 }), 'price', false)).toEqual([
      { kind: 'food', cents: 600, other: 'shop-b' },
    ]);
    expect(reasons(why({ foodCents: 600, guessedCents: 400, errorCents: 200 }), 'price', false)).toEqual([
      { kind: 'little', other: 'shop-b' },
    ]);
  });

  it('say nothing of less than a euro', () => {
    expect(reasons(why({ foodCents: 99, spoilingCents: 99, tasteCents: 99 }), 'price', false)).toEqual([
      { kind: 'little', other: 'shop-b' },
    ]);
  });

  it('name at most two, the largest first, and say when the winner costs more', () => {
    const parts = why({ foodCents: -200, spoilingCents: 500, tasteCents: 100 });
    expect(reasons(parts, 'price', false)).toEqual([{ kind: 'spoil', dearerCents: 200 }, { kind: 'taste' }]);
  });

  it('claim nothing where the shop was taken for another cause', () => {
    const big = why({ foodCents: 900, spoilingCents: 900 });
    expect(reasons(big, 'betterKnown', true)).toEqual([{ kind: 'betterKnown', other: 'shop-b' }]);
    expect(reasons(big, 'usual', false)).toEqual([{ kind: 'usual', other: 'shop-b' }]);
    expect(reasons(big, 'price', true)).toEqual([{ kind: 'nearlySame', other: 'shop-b' }]);
  });
});

const option = (chains: string[], patch: Partial<ShopOption> = {}): ShopOption => ({
  chains,
  plan: {
    id: 'plan',
    weekStart: '2027-01-10',
    shoppingDay: '2027-01-09',
    batches: [],
    meals: [],
    guests: [],
  },
  lines: [],
  foodCostCents: 5000,
  tillCents: 6000,
  estimatedCents: 600,
  spoilingCents: 0,
  scoreCents: 5000,
  freezerUsed: 0,
  later: [],
  laterCents: 0,
  stockUp: [],
  coverage: 'complete',
  meals: [],
  unusedStock: [],
  toCheck: [],
  ...patch,
});

const input = (patch: Partial<OptimiseInput> = {}): OptimiseInput =>
  ({
    chains: ['shop-a', 'shop-b'],
    tripDay: '2027-01-09',
    thresholdCents: 800,
    coverage: ['shop-a', 'shop-b'].map((chain) => ({
      chain,
      validOn: '2027-01-09',
      status: 'complete',
      checkedAt: '2027-01-08T06:00:00Z',
    })),
    recipes: new Map(),
    ingredients: new Map(),
    ...patch,
  }) as OptimiseInput;

const answer = (patch: Partial<OptimiseResult> = {}): OptimiseResult => {
  const best = option(['shop-a']);
  const other = option(['shop-b'], { foodCostCents: 5600, scoreCents: 5600 });
  return {
    best,
    runnerUp: other,
    ranked: [best, other],
    choice: 'price',
    nearlySame: false,
    pair: null,
    trip: 'yes',
    basis: 'offers',
    finished: true,
    unchecked: [],
    couldBeCheaper: [],
    noWeek: [],
    blockedByStockUp: [],
    problems: [],
    ...patch,
  };
};

const now = new Date('2027-01-08T12:00:00Z');
/** The lead in food is the difference of the two, and so much of it is guessed. */
const explain = (guessedCents: number) => (_: OptimiseInput, a: ShopOption, b: ShopOption) =>
  why({ against: b.chains, foodCents: b.foodCostCents - a.foodCostCents, guessedCents });

describe('the recommendation', () => {
  it('compares the food of the others, only where it is more than a guess', () => {
    const sure = toRecommendation(answer(), input(), now, explain(0));
    expect(sure.others).toMatchObject([{ chain: 'shop-b', kind: 'dearer', cents: 600, about: true }]);
    const unsure = toRecommendation(answer(), input(), now, explain(700));
    // "A little ahead of Shop B" is all that is said of it.
    expect(unsure.reasons).toEqual([{ kind: 'little', other: 'shop-b' }]);
    expect(unsure.others).toEqual([]);
  });

  it('claims nothing where every price is guessed, or no shop has offers', () => {
    const guessed = [
      option(['shop-a'], { estimatedCents: 6000 }),
      option(['shop-b'], { foodCostCents: 5600, estimatedCents: 6000 }),
    ];
    const all = answer({ best: guessed[0]!, runnerUp: guessed[1]!, ranked: guessed });
    const none = toRecommendation(all, input(), now, explain(0));
    expect(none.others).toMatchObject([{ kind: 'unsure' }]);
    expect(none.reasons).toEqual([]);
    const usual = toRecommendation(answer({ basis: 'usual' }), input(), now, explain(0));
    expect([usual.others, usual.reasons]).toEqual([[], []]);
    expect(usual.unchecked).toEqual(['shop-a', 'shop-b']);
    expect(usual.second).toEqual({ kind: 'needsAll' });
  });

  it('offers two shops only if the pair saves the threshold', () => {
    const pair = option(['shop-a', 'shop-b']);
    const view = (savingCents: number, patch: Partial<OptimiseResult> = {}, given = input()) =>
      toRecommendation(
        answer({ pair: { option: pair, savingCents, errorCents: 0 }, ...patch }),
        given,
        now,
        explain(0),
      ).second;
    expect(view(800)).toMatchObject({ kind: 'pair', savingCents: 800 });
    expect(view(799)).toEqual({ kind: 'none' });
    expect(view(799, { finished: false })).toEqual({ kind: 'late' });
    expect(view(799, {}, input({ coverage: [] }))).toEqual({ kind: 'needsAll' });
    expect(view(900, {}, input({ chains: ['shop-a'] }))).toBeNull();
  });

  it('says how much is estimated, and never "none" or "all" of a part', () => {
    const percent = (estimatedCents: number) => {
      const best = option(['shop-a'], { estimatedCents });
      return toRecommendation(answer({ best, ranked: [best] }), input(), now, explain(0)).best!
        .estimatedPercent;
    };
    expect([percent(0), percent(1), percent(1500), percent(5999), percent(6000)]).toEqual([
      0, 1, 25, 99, 100,
    ]);
  });

  it('warns of offers that are partial or old', () => {
    const coverage = input().coverage.map((row) =>
      row.chain === 'shop-b'
        ? { ...row, status: 'partial' as const, checkedAt: '2027-01-01T00:00:00Z' }
        : row,
    );
    const view = toRecommendation(
      answer({ couldBeCheaper: ['shop-b'] }),
      input({ coverage }),
      now,
      explain(0),
    );
    expect(view.partial).toEqual([{ chain: 'shop-b', couldBeCheaper: true }]);
    expect(view.old).toEqual([{ chain: 'shop-b', checkedAt: '2027-01-01T00:00:00Z' }]);
  });

  it('names food from home once, what has to be used first, first', () => {
    const use = (ingredientId: string, useBy: string | null, rough = false) => ({
      stockId: `${ingredientId}-${useBy}`,
      ingredientId,
      grams: 1,
      useBy,
      rough,
    });
    const meals = [
      { batchId: 'a', why: 'price', offers: [], usesUp: [use('rice', null), use('mince', '2027-01-12')] },
      {
        batchId: 'b',
        why: 'price',
        offers: [],
        usesUp: [use('spinach', '2027-01-10', true), use('mince', '2027-01-09')],
      },
    ] as unknown as ShopOption['meals'];
    expect(usedFood(option(['shop-a'], { meals }))).toEqual([
      { ingredientId: 'mince', ifEnough: false },
      { ingredientId: 'spinach', ifEnough: true },
      { ingredientId: 'rice', ifEnough: false },
    ]);
  });
});

describe('the key of an input', () => {
  it('changes with the data, and not with what is the search itself', () => {
    const base = input({ id: 'one', seed: 1, stock: [], keep: { batches: [], meals: [] } });
    expect(inputKey({ ...base, id: 'two', seed: 7 })).toBe(inputKey(base));
    expect(inputKey({ ...base, thresholdCents: 900 })).not.toBe(inputKey(base));
    expect(inputKey({ ...base, coverage: [] })).not.toBe(inputKey(base));
  });
});
