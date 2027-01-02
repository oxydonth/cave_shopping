import { describe, expect, it } from 'vitest';
import type { OptimiseInput, OptimiseResult, ShopOption } from '../../domain/types.ts';
import type { ShopReasons } from '../../optimiser/explain.ts';
import { inputKey, reasons, toRecommendation, usedFood, type Reason } from './viewModel.ts';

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
    const parts = why({ foodCents: 600 });
    expect(reasons(parts, 'price', false, 'dearer')).toEqual([{ kind: 'food', cents: 600, other: 'shop-b' }]);
    expect(reasons(parts, 'price', false, 'unsure')).toEqual([{ kind: 'guess' }]);
  });

  it('say nothing of less than a euro', () => {
    const parts = why({ foodCents: 99, spoilingCents: 99, tasteCents: 99 });
    expect(reasons(parts, 'price', false, 'same')).toEqual([{ kind: 'little', other: 'shop-b' }]);
  });

  it('name at most two, the largest first, and say when the winner costs more', () => {
    const parts = why({ foodCents: -200, spoilingCents: 500, tasteCents: 100 });
    expect(reasons(parts, 'price', false, 'cheaper')).toEqual([
      { kind: 'spoil', dearerCents: 200 },
      { kind: 'taste' },
    ]);
    // By how much it is dearer is only said where that is known.
    expect(reasons(parts, 'price', false, 'unsure')).toEqual([
      { kind: 'spoil', dearerCents: 0 },
      { kind: 'taste' },
    ]);
  });

  it('claim nothing where the shop was taken for another cause', () => {
    const big = why({ foodCents: 900, spoilingCents: 900 });
    expect(reasons(big, 'betterKnown', true, 'same')).toEqual([{ kind: 'betterKnown', other: 'shop-b' }]);
    expect(reasons(big, 'usual', false, 'same')).toEqual([{ kind: 'usual', other: 'shop-b' }]);
    expect(reasons(why(), 'price', true, 'same')).toEqual([{ kind: 'nearlySame', other: 'shop-b' }]);
  });

  it('name no shop as costing the same where that cannot be told', () => {
    for (const compared of ['unsure', 'dearer', 'cheaper'] as const) {
      expect(reasons(why(), 'betterKnown', true, compared)).toEqual([{ kind: 'betterKnown', other: null }]);
      expect(reasons(why(), 'usual', false, compared)).toEqual([{ kind: 'usual', other: null }]);
    }
    expect(reasons(why(), 'price', true, 'unsure')).toEqual([{ kind: 'guess' }]);
    expect(reasons(why({ foodCents: -150 }), 'price', true, 'cheaper')).toEqual([{ kind: 'overall' }]);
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
    // Nothing says "ahead of Shop B" while the line below cannot tell which is cheaper.
    expect(unsure.reasons).toEqual([{ kind: 'guess' }]);
    expect(unsure.others).toMatchObject([{ chain: 'shop-b', kind: 'unsure' }]);
  });

  /** Every reason beside every remark: the page never says two things that cannot both be true. */
  it('agrees with itself, whatever decided and whatever is known of the other shop', () => {
    const seen = new Set<string>();
    for (const choice of ['price', 'betterKnown', 'usual'] as const)
      for (const nearlySame of [false, true])
        for (const food of [-600, -50, 0, 50, 600])
          for (const guessedCents of [0, 10_000])
            for (const estimatedCents of [600, 6000])
              for (const spoilingCents of [0, 500])
                for (const tasteCents of [0, 500]) {
                  const best = option(['shop-a'], { estimatedCents });
                  const other = option(['shop-b'], { foodCostCents: 5000 + food, estimatedCents });
                  const view = toRecommendation(
                    answer({ best, runnerUp: other, ranked: [best, other], choice, nearlySame }),
                    input(),
                    now,
                    (_, a, b) => ({
                      ...explain(guessedCents)(_, a, b),
                      spoilingCents,
                      tasteCents,
                    }),
                  );
                  const remark = view.others.find((one) => one.chain === 'shop-b');
                  const asSame = (reason: Reason) => 'other' in reason && reason.other !== null;
                  expect(view.reasons.length).toBeGreaterThan(0);
                  for (const reason of view.reasons) {
                    seen.add(`${reason.kind} ${remark?.kind ?? 'silent'}`);
                    if (reason.kind === 'food') {
                      expect(remark).toMatchObject({ kind: 'dearer', cents: reason.cents });
                    } else if (asSame(reason)) {
                      // "About the same as Shop B": the costs can be told apart from nothing.
                      expect([remark, Math.abs(food) < 100, estimatedCents]).toEqual([undefined, true, 600]);
                    } else if (reason.kind === 'spoil' && reason.dearerCents) {
                      expect(remark).toMatchObject({ kind: 'cheaper', cents: reason.dearerCents });
                    } else if (reason.kind === 'guess') {
                      expect(remark?.kind).toBe('unsure');
                    }
                  }
                }
    // Every reason was met, each beside what it may stand beside.
    expect([...seen].sort()).toEqual([
      'betterKnown cheaper',
      'betterKnown dearer',
      'betterKnown silent',
      'betterKnown unsure',
      'food dearer',
      'guess unsure',
      'little silent',
      'nearlySame silent',
      'overall cheaper',
      'spoil cheaper',
      'spoil dearer',
      'spoil same',
      'spoil unsure',
      'taste cheaper',
      'taste dearer',
      'taste same',
      'taste unsure',
      'usual cheaper',
      'usual dearer',
      'usual silent',
      'usual unsure',
    ]);
  });

  it('claims nothing where every price is guessed, or no shop has offers', () => {
    const guessed = [
      option(['shop-a'], { estimatedCents: 6000 }),
      option(['shop-b'], { foodCostCents: 5600, estimatedCents: 6000 }),
    ];
    const all = answer({ best: guessed[0]!, runnerUp: guessed[1]!, ranked: guessed });
    const none = toRecommendation(all, input(), now, explain(0));
    expect(none.others).toMatchObject([{ kind: 'unsure' }]);
    expect(none.reasons).toEqual([{ kind: 'guess' }]);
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
