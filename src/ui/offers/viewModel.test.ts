import { describe, expect, it } from 'vitest';
import type { OptimiseInput, OptimiseResult, ShopComparison, ShopOption } from '../../domain/types.ts';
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

/** What the optimiser says of Shop B beside the recommended one. */
const shopB = (kind: ShopComparison['kind'], foodCents = 0): ShopComparison => ({
  chain: 'shop-b',
  kind,
  foodCents,
});

describe('the reasons', () => {
  const told = (
    parts: Partial<ShopReasons>,
    compared: ShopComparison,
    choice: OptimiseResult['choice'] = 'price',
    nearlySame = false,
    finished = true,
  ) => reasons(why(parts), choice, nearlySame, compared, finished);

  it('claim a saving in food only where the shop is surely dearer', () => {
    const parts = { foodCents: 600 };
    expect(told(parts, shopB('dearer', 600))).toEqual([{ kind: 'food', cents: 600, other: 'shop-b' }]);
    expect(told(parts, shopB('unsure', 600))).toEqual([{ kind: 'guess' }]);
  });

  it('say nothing of less than a euro', () => {
    const parts = { foodCents: 99, spoilingCents: 99, tasteCents: 99 };
    expect(told(parts, shopB('same', 99))).toEqual([{ kind: 'little', other: 'shop-b' }]);
  });

  it('name at most two, the largest first, and say when the winner costs more', () => {
    const parts = { foodCents: -200, spoilingCents: 500, tasteCents: 100 };
    expect(told(parts, shopB('cheaper', -200))).toEqual([
      { kind: 'spoil', dearerCents: 200 },
      { kind: 'taste' },
    ]);
    // By how much it is dearer is only said where that is known.
    expect(told(parts, shopB('unsure', -200))).toEqual([
      { kind: 'spoil', dearerCents: 0 },
      { kind: 'taste' },
    ]);
  });

  it('claim nothing where the shop was taken for another cause', () => {
    const big = { foodCents: 900, spoilingCents: 900 };
    expect(told(big, shopB('same'), 'betterKnown', true)).toEqual([{ kind: 'betterKnown', other: 'shop-b' }]);
    expect(told(big, shopB('same'), 'usual')).toEqual([{ kind: 'usual', other: 'shop-b' }]);
    expect(told({}, shopB('same'), 'price', true)).toEqual([{ kind: 'nearlySame', other: 'shop-b' }]);
  });

  it('name no shop as costing the same where that is not said of it', () => {
    for (const kind of ['unsure', 'dearer', 'cheaper'] as const) {
      expect(told({}, shopB(kind), 'betterKnown', true)).toEqual([{ kind: 'betterKnown', other: null }]);
      expect(told({}, shopB(kind), 'usual')).toEqual([{ kind: 'usual', other: null }]);
    }
    expect(told({}, shopB('unsure'), 'price', true)).toEqual([{ kind: 'guess' }]);
    expect(told({}, shopB('cheaper', -150), 'price', true)).toEqual([{ kind: 'overall' }]);
  });

  it('compare nothing with a week that a stopped search may not have finished', () => {
    const parts = { spoilingCents: 900, tasteCents: 900 };
    expect(told(parts, shopB('unsure', 600), 'price', false, false)).toEqual([{ kind: 'late' }]);
    expect(told(parts, shopB('cheaper', -600), 'price', false, false)).toEqual([
      { kind: 'spoil', dearerCents: 600 },
      { kind: 'taste' },
    ]);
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
    others: [shopB('dearer', 600)],
    notSearched: [],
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
  it('takes each line about another shop from what the optimiser says of it', () => {
    const ranked = [
      option(['shop-a'], { estimatedCents: 0 }),
      option(['shop-b'], { foodCostCents: 5600, estimatedCents: 0 }),
      option(['shop-c'], { foodCostCents: 4200, estimatedCents: 300 }),
    ];
    const others: ShopComparison[] = [
      shopB('dearer', 600),
      { chain: 'shop-c', kind: 'unsure', foodCents: -800 },
    ];
    const given = answer({ best: ranked[0]!, runnerUp: ranked[1]!, ranked, others });
    const view = toRecommendation(given, input(), now, explain(0));
    expect(view.others).toMatchObject([
      { chain: 'shop-b', kind: 'dearer', cents: 600, about: false },
      { chain: 'shop-c', kind: 'unsure', cents: 800, about: true },
    ]);
  });

  it('blames no guessed price for a shop that was not compared in time', () => {
    const given = answer({ finished: false, others: [shopB('unsure', 600)], notSearched: ['shop-c'] });
    const view = toRecommendation(given, input(), now, explain(0));
    expect(view.others).toMatchObject([
      { chain: 'shop-b', kind: 'late' },
      { chain: 'shop-c', kind: 'late' },
    ]);
    expect(view.reasons).toEqual([{ kind: 'late' }]);
    // Also where nothing at all was found.
    const none = answer({
      best: null,
      runnerUp: null,
      ranked: [],
      others: [],
      finished: false,
      notSearched: ['shop-b'],
    });
    expect(toRecommendation(none, input(), now, explain(0)).others).toMatchObject([{ kind: 'late' }]);
  });

  /** Every reason beside every line about the shop: the page never says two things that cannot both be true. */
  it('agrees with itself, whatever decided and whatever is known of the other shop', () => {
    const compared: ShopComparison[] = [
      shopB('dearer', 600),
      shopB('cheaper', -600),
      shopB('same', 50),
      shopB('same', -50),
      shopB('unsure', 600),
      shopB('unsure', -600),
    ];
    const seen = new Set<string>();
    for (const choice of ['price', 'betterKnown', 'usual'] as const)
      for (const one of compared)
        for (const finished of [true, false])
          for (const nearlySame of [false, true])
            for (const spoilingCents of [0, 500])
              for (const tasteCents of [0, 500]) {
                // What a stopped search can say, and what it means by `nearlySame`.
                if (!finished && one.kind !== 'cheaper' && one.kind !== 'unsure') continue;
                if (nearlySame && one.kind !== 'same') continue;
                const best = option(['shop-a']);
                const other = option(['shop-b'], { foodCostCents: 5000 + one.foodCents });
                const view = toRecommendation(
                  answer({
                    best,
                    runnerUp: other,
                    ranked: [best, other],
                    others: [one],
                    choice,
                    nearlySame,
                    finished,
                  }),
                  input(),
                  now,
                  (_, a, b) => ({ ...explain(0)(_, a, b), spoilingCents, tasteCents }),
                );
                const line = view.others.find(({ chain }) => chain === 'shop-b');
                expect(view.reasons.length).toBeGreaterThan(0);
                for (const reason of view.reasons) {
                  seen.add(`${reason.kind} ${line?.kind ?? 'silent'}`);
                  if (reason.kind === 'food') {
                    expect(line).toMatchObject({ kind: 'dearer', cents: reason.cents });
                  } else if ('other' in reason && reason.other !== null) {
                    // "About the same as Shop B" has said it: no line beside it.
                    expect([line, one.kind]).toEqual([undefined, 'same']);
                  } else if (reason.kind === 'spoil' && reason.dearerCents) {
                    expect(line).toMatchObject({ kind: 'cheaper', cents: reason.dearerCents });
                  } else if (reason.kind === 'guess') {
                    expect(line?.kind).toBe('unsure');
                  } else if (reason.kind === 'late') {
                    expect(line?.kind).toBe('late');
                  }
                }
                if (!finished) expect(line?.kind).not.toBe('unsure');
              }
    // Every reason was met, each beside what it may stand beside.
    expect([...seen].sort()).toEqual([
      'betterKnown cheaper',
      'betterKnown dearer',
      'betterKnown late',
      'betterKnown silent',
      'betterKnown unsure',
      'food dearer',
      'guess unsure',
      'late late',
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
      'usual late',
      'usual silent',
      'usual unsure',
    ]);
  });

  it('claims nothing where no shop has offers', () => {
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
      return toRecommendation(
        answer({ best, runnerUp: null, ranked: [best], others: [] }),
        input(),
        now,
        explain(0),
      ).best!.estimatedPercent;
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
