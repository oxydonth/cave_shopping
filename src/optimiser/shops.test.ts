// privacy: sample-data
// The order of work and the choice, case by case.
import { describe, expect, it } from 'vitest';
import { addDays } from '../domain/dates.ts';
import { rng } from '../domain/random.ts';
import type {
  Id,
  Keep,
  OfferCoverage,
  OptimiseInput,
  ShopOption,
  StockItem,
  WeekInput,
  WeekPlan,
} from '../domain/types.ts';
import { buildWeek } from '../logic/build.ts';
import { allowedFor } from '../logic/fit.ts';
import { potOf } from '../logic/pot.ts';
import { allocate } from '../logic/stock.ts';
import { runs } from '../logic/test/random-week.ts';
import { guessedLead, pairOf, priceError } from './choice.ts';
import { createJudge, type Judge } from './exact.ts';
import { inOrder } from './in-order.ts';
import { optimise } from './index.ts';
import { TIERS } from './limits.ts';
import { reprice } from './reprice.ts';
import { compare, type Hooks } from './shops.ts';
import { wrongBasket, wrongMoney, wrongRules } from './test/checks.ts';
import { invented, TRIP, type Setting } from './test/data.ts';
import { openWorld } from './world.ts';

const SMALL: Hooks = { tier: TIERS.small };
const run = (input: OptimiseInput, hooks: Hooks = SMALL) => compare(input, hooks).result;
const input = (seed: number, setting: Setting = {}) => invented(seed, setting).input;
const wrong = (given: OptimiseInput, option: ShopOption) => [
  ...wrongRules(given, option),
  ...wrongMoney(given, option),
  ...wrongBasket(given, option),
];
const chainsOf = (options: readonly ShopOption[]) => options.map((option) => option.chains.join('+')).sort();
const settle = (given: OptimiseInput, plan: WeekPlan): OptimiseInput => {
  const keep: Keep = { batches: plan.batches, meals: plan.meals };
  return { ...given, keep };
};
const weekOf = (given: WeekInput): WeekPlan => {
  const built = buildWeek(given);
  if (!('plan' in built)) throw new Error('No week');
  return built.plan;
};
/** Everything that a week needs, sealed and good for long. */
const stockFor = (given: OptimiseInput, plan: WeekPlan, more = 1.02): StockItem[] => {
  const opts = { open: [], freezerGrams: Infinity };
  const { needs, later } = allocate(plan, [], given.recipes, given.ingredients, given.today, opts);
  const grams = new Map<Id, number>();
  for (const need of [...needs, ...later])
    grams.set(need.ingredientId, (grams.get(need.ingredientId) ?? 0) + need.grams * more);
  return [...grams].map(([ingredientId, amount]) => ({
    id: `home-${ingredientId}`,
    ingredientId,
    grams: amount,
    opened: true,
    useBy: addDays(given.weekStart, 30),
    place: 'fridge',
    level: 'exact',
  }));
};

describe('the same input', () => {
  const shuffled = <T>(all: readonly T[], random: () => number): T[] =>
    all
      .map((one) => ({ one, at: random() }))
      .sort((a, b) => a.at - b.at)
      .map(({ one }) => one);

  it('gives the same answer on both phones, whatever the order of its rows', () => {
    for (const seed of [6001, 6002, 6003]) {
      const given = input(seed, { home: 0.4 });
      const random = rng(seed);
      const other: OptimiseInput = {
        ...given,
        people: shuffled(given.people, random),
        recipes: new Map(shuffled([...given.recipes], random)),
        ingredients: new Map(shuffled([...given.ingredients], random)),
        stock: shuffled(given.stock, random),
        recentRecipes: shuffled(given.recentRecipes, random),
        chains: shuffled(given.chains, random),
        quotes: shuffled(given.quotes, random),
        offers: shuffled(given.offers, random),
        coverage: shuffled(given.coverage, random),
      };
      expect(other.quotes).not.toEqual(given.quotes);
      const before = structuredClone(given);
      const once = run(given);
      expect(run(other)).toEqual(once);
      expect(given).toEqual(before);
    }
  });

  it('gives each dish an id that no other week has, always the same one', () => {
    const given = input(6005, { shops: 1 });
    const idsOf = (one: OptimiseInput): Id[] => run(one).best!.plan.batches.map((batch) => batch.id);
    const ids = idsOf(given);
    expect(new Set(ids).size).toBe(ids.length);
    expect(idsOf(given)).toEqual(ids);
    const others = idsOf({ ...given, id: `${given.id}-next` });
    expect(others.length).toBeGreaterThan(5);
    expect(others.filter((id) => ids.includes(id))).toEqual([]);
  });

  it('comes through `optimise` with its progress', () => {
    const seen: number[] = [];
    const found = optimise(input(6004), (done) => seen.push(done));
    expect(found.best).not.toBeNull();
    expect(seen.length).toBeGreaterThan(10);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(1);
    const controller = new AbortController();
    controller.abort();
    expect(() => optimise(input(6004), undefined, controller.signal)).toThrow();
  });
});

describe('offers of a shop', () => {
  const withStatus = (given: OptimiseInput, status: OfferCoverage['status'] | null): OptimiseInput => ({
    ...given,
    coverage: given.coverage.flatMap((row) =>
      row.chain !== 'shop-a' ? [row] : status ? [{ ...row, status }] : [],
    ),
  });

  it('are never taken for complete if nobody checked them, even in the cheapest shop', () => {
    const given = input(6011, { level: [0.7, 1, 1.05] });
    const complete = run(withStatus(given, 'complete'));
    expect(complete.best!.chains).toEqual(['shop-a']);
    expect(complete.best!.coverage).toBe('complete');
    const partial = run(withStatus(given, 'partial'));
    expect(partial.best!.coverage).toBe('partial');
    expect(partial.pair).toBeNull();
    expect(partial.unchecked).toEqual([]);
    for (const status of ['unchecked', null] as const) {
      const found = run(withStatus(given, status));
      expect(found.unchecked).toEqual(['shop-a']);
      expect(chainsOf(found.ranked)).toEqual(['shop-b', 'shop-c']);
      expect(chainsOf([found.best!, found.runnerUp!])).toEqual(['shop-b', 'shop-c']);
      expect(found.pair?.option.chains ?? []).not.toContain('shop-a');
    }
    const wrongDay = {
      ...given,
      coverage: given.coverage.map((row) => ({ ...row, validOn: addDays(TRIP, 1) })),
    };
    expect(run(wrongDay)).toMatchObject({ best: null, ranked: [], unchecked: given.chains });
  });

  it('may be cheaper than known in a shop that lost and was only partly checked', () => {
    const given = withStatus(input(6012, { level: [1.3, 1, 1] }), 'partial');
    expect(run(given).couldBeCheaper).toEqual(['shop-a']);
  });

  it('count on their days only', () => {
    const given = input(6013, { shops: 2 });
    const without = run({
      ...given,
      quotes: given.quotes.filter((quote) => quote.basis !== 'offer'),
      offers: [],
    });
    const at = (from: number, to: number) =>
      run({
        ...given,
        offers: given.offers.map((offer) => ({
          ...offer,
          validFrom: addDays(TRIP, from),
          validTo: addDays(TRIP, to),
        })),
      });
    for (const outside of [at(-6, -1), at(1, 6)]) {
      expect(outside.ranked).toEqual(without.ranked);
      expect(outside.problems.some((problem) => problem.code === 'badInput')).toBe(true);
    }
    for (const inside of [at(-6, 0), at(0, 6)]) {
      expect(inside.best!.lines.some((line) => line.quote.basis === 'offer')).toBe(true);
      expect(inside.best!.scoreCents).toBeLessThan(without.best!.scoreCents);
      expect(inside.problems).toEqual([]);
    }
  });

  it('are left out for all shops if the usual prices are asked for', () => {
    const given = { ...input(6014, { shops: 2 }), useUsualPrices: true, coverage: [] };
    const found = run(given);
    expect(found).toMatchObject({ basis: 'usual', unchecked: [], pair: null });
    expect(found.best!.coverage).toBeNull();
    for (const option of found.ranked) {
      expect(wrongMoney(given, option)).toEqual([]);
      expect(option.lines.flatMap((line) => line.buys).some(({ quote }) => quote.basis === 'offer')).toBe(
        false,
      );
    }
  });
});

describe('the shops', () => {
  it('are five at most, and one if only one is asked for', () => {
    const given = input(6021, { shops: 5 });
    const six = run({ ...given, chains: [...given.chains, 'shop-f'] });
    expect(six.best).toBeNull();
    expect(six.problems).toEqual([{ code: 'badInput', severity: 'error', actual: 6, limit: 5 }]);
    const one = run({ ...given, onlyChain: 'shop-d' });
    expect(chainsOf(one.ranked)).toEqual(['shop-d']);
    expect(one).toMatchObject({ runnerUp: null, pair: null, unchecked: [] });
    expect(one.best!.chains).toEqual(['shop-d']);
  });

  it('sell what they are said not to sell in no week', () => {
    const given = input(6022);
    const popular = run(given).ranked.flatMap((option) => option.lines.map((line) => line.ingredientId));
    const notSold = [...new Set(popular)].filter((_, n) => n % 3 === 0);
    const less = {
      ...given,
      notSold: notSold.flatMap((ingredientId) => [
        { chain: 'shop-a', ingredientId },
        { chain: 'shop-b', ingredientId },
      ]),
    };
    const found = run(less);
    expect(found.ranked.length).toBeGreaterThan(0);
    for (const option of found.ranked) {
      expect(wrong(less, option)).toEqual([]);
      if (option.chains[0] !== 'shop-c')
        for (const line of option.lines) expect(notSold).not.toContain(line.ingredientId);
    }
  });

  it('have no week if a settled dish needs what they do not sell, and say so', () => {
    const given = input(6023, { home: 0, shops: 2 });
    const plan = weekOf(given);
    const needs = allocate(plan, given.stock, given.recipes, given.ingredients, TRIP, { open: [] }).needs;
    const { ingredientId } = needs.find((need) => !given.ingredients.get(need.ingredientId)!.stockUp)!;
    const settled = { ...settle(given, plan), notSold: [{ chain: 'shop-a', ingredientId }] };
    const found = run(settled);
    expect(chainsOf(found.ranked)).toEqual(['shop-b']);
    expect(found.noWeek).toMatchObject([{ chain: 'shop-a', problems: [{ code: 'notSold', ingredientId }] }]);
    expect(found.notSearched).toEqual([]);
    expect(found.best!.plan.batches).toEqual([...plan.batches].sort((a, b) => (a.id < b.id ? -1 : 1)));
  });
});

describe('a second shop', () => {
  /** Every other food is cheap in one shop and dear in the other. */
  const split = (seed: number, by: number, setting: Setting = {}): OptimiseInput => {
    const given = input(seed, { shops: 2, known: [1, 1], level: [1, 1], offers: 0, home: 0, ...setting });
    const ids = [...new Set(given.quotes.map((quote) => quote.ingredientId))].sort();
    const quotes = given.quotes.map((quote) => {
      const isCheap = ids.indexOf(quote.ingredientId) % 2 === given.chains.indexOf(quote.chain);
      return {
        ...quote,
        priceCents: Math.max(1, Math.round(quote.priceCents * (isCheap ? 1 - by : 1 + by))),
      };
    });
    return { ...given, quotes };
  };

  it('comes only with the saving that it promises', () => {
    const given = split(6031, 0.45);
    const found = run(given);
    const { option, savingCents, errorCents } = found.pair!;
    expect(option.chains).toEqual(['shop-a', 'shop-b']);
    expect(new Set(option.lines.map((line) => line.chain)).size).toBe(2);
    expect(wrong(given, option)).toEqual([]);
    expect(savingCents).toBe(found.best!.foodCostCents - option.foodCostCents);
    expect(savingCents).toBeGreaterThanOrEqual(800);
    expect(errorCents).toBe(0);
    expect(run({ ...given, thresholdCents: savingCents + 1 }).pair).toBeNull();
    expect(run({ ...given, onlyChain: 'shop-a' }).pair).toBeNull();
  });

  it('is not even looked for where the offers of one are not all known, as it could not be recommended', () => {
    const given = split(6031, 0.45);
    const all = compare(given, SMALL);
    const [, second] = all.result.ranked;
    const coverage = given.coverage.map((row) =>
      second!.chains.includes(row.chain) ? { ...row, status: 'partial' as const } : row,
    );
    const less = compare({ ...given, coverage }, SMALL);
    expect(less.result).toMatchObject({ best: { chains: all.result.best!.chains }, pair: null });
    expect(less.evaluations).toBeLessThan(all.evaluations - TIERS.small.bestPair);
  });

  it('keeps all four rules on random shops', { timeout: 300_000 }, () => {
    let pairs = 0;
    for (let n = 0; n < runs(40); n++) {
      const seed = 6101 + n;
      const given = { ...split(seed, 0.1 + 0.05 * (n % 6), { known: [0.5, 0.9] }), thresholdCents: 150 };
      const { pair, best, ranked } = run(given);
      if (!pair) continue;
      pairs++;
      const { option } = pair;
      for (const single of [best!, ranked.filter((one) => one.chains.length === 1)[0]!]) {
        const saving = single.foodCostCents - option.foodCostCents;
        expect(saving).toBeGreaterThanOrEqual(150);
        expect(single.scoreCents - option.scoreCents).toBeGreaterThanOrEqual(150);
        expect(saving).toBeGreaterThan(priceError(option, single, given.priceMargin));
        expect(single.coverage).toBe('complete');
      }
      expect(wrong(given, option)).toEqual([]);
    }
    expect(pairs).toBeGreaterThan(runs(40) / 5);
  });

  it(
    'is found if the week of one shop, simply bought in two, already saves enough',
    { timeout: 300_000 },
    () => {
      let expected = 0;
      for (let n = 0; n < runs(30); n++) {
        const seed = 6171 + n;
        const setting = { shops: 2 + (n % 3), known: [0.9, 1, 0.7, 0.95], level: [1, 1, 1, 1] };
        const given = { ...split(seed, 0.12 + 0.02 * (n % 4), setting), thresholdCents: 300 };
        const { pair, best, ranked } = run(given);
        const world = openWorld(inOrder(given));
        const guessOf = (one: ShopOption, other: ShopOption) => guessedLead(world, one, other);
        const judge = createJudge(world);
        const simple = ranked.flatMap((option) =>
          given.chains.flatMap((a, at) =>
            given.chains.slice(at + 1).flatMap((b) => {
              const judged = judge.judgePlan(
                option.plan,
                [a, b].map((chain) => world.chains.indexOf(chain)),
              );
              const both: ShopOption = { ...option, ...judged.priced, chains: [a, b] };
              return judged.isGood && judged.missed === 0 && pairOf(both, best!, ranked[0]!, given, guessOf)
                ? [both.scoreCents]
                : [];
            }),
          ),
        );
        if (simple.length === 0) continue;
        expected++;
        expect(pair, `seed ${seed}`).not.toBeNull();
        expect(pair!.option.scoreCents, `seed ${seed}`).toBeLessThanOrEqual(Math.min(...simple));
      }
      expect(expected).toBeGreaterThan(runs(30) / 5);
    },
  );
});

describe('a shop of which little is known', () => {
  /** Each shop with its own level; the prices of `unknown` are only the median of the others. */
  const withUnknown = (seed: number, level: readonly number[], unknown: string, offers = 0) => {
    const { input: given, truth } = invented(seed, {
      shops: level.length,
      known: level.map(() => 1),
      level,
      offers,
    });
    const quotes = given.quotes.map((quote) => {
      if (quote.chain !== unknown || quote.basis === 'offer') return quote;
      const others = given.quotes
        .filter(
          (one) =>
            one.chain !== unknown &&
            one.basis === 'known' &&
            one.ingredientId === quote.ingredientId &&
            one.packGrams === quote.packGrams,
        )
        .map((one) => one.priceCents)
        .sort((a, b) => a - b);
      const middle = others.length >> 1;
      const median = others.length % 2 ? others[middle]! : (others[middle - 1]! + others[middle]!) / 2;
      return { ...quote, basis: 'estimate' as const, priceCents: Math.max(1, Math.ceil(median)) };
    });
    return { given: { ...given, quotes, usualChain: null }, truth };
  };
  const unchecked = (given: OptimiseInput, chain: string): OptimiseInput => ({
    ...given,
    coverage: given.coverage.filter((row) => row.chain !== chain),
  });

  it('is never recommended over a known dear one for its guesses', { timeout: 300_000 }, () => {
    let looksCheaper = 0;
    for (let seed = 6501; seed < 6501 + runs(15); seed++) {
      // A is known and dear, nobody knows a price of B, C is known and cheap.
      const { given } = withUnknown(seed, [1.25, 1, 0.75], 'shop-b');
      expect(run(given).best!.chains, `seed ${seed}`).toEqual(['shop-c']);

      // Today nobody can say anything of C, but its prices still make those of B look low.
      const without = unchecked(given, 'shop-c');
      const found = run(without);
      const [a, b] = ['shop-a', 'shop-b'].map((chain) =>
        found.ranked.find((one) => one.chains[0] === chain)!,
      );
      if (b!.scoreCents < a!.scoreCents - priceError(a!, b!, given.priceMargin)) looksCheaper++;
      expect(found.best!.chains, `seed ${seed}`).toEqual(['shop-a']);
      // A lead that is only guessed: nobody says that they cost the same, or which one is cheaper.
      expect(found).toMatchObject({
        choice: 'betterKnown',
        others: [{ chain: 'shop-b', kind: 'unsure' }],
        nearlySame: false,
        pair: null,
      });
      expect(b!.estimatedCents).toBe(b!.tillCents);
      // The usual one wins where nobody can say which one is cheaper. Its missing prices do not help it
      // against C, though: that one has a real lead, also if B may be as cheap.
      const usual = { usualChain: 'shop-b' };
      expect(run({ ...without, ...usual })).toMatchObject({ best: { chains: ['shop-b'] }, choice: 'usual' });
      expect(run({ ...given, ...usual }).best!.chains, `seed ${seed}`).toEqual(['shop-c']);
    }
    // Otherwise this test would show nothing.
    expect(looksCheaper).toBeGreaterThan(runs(15) / 2);
  });

  it(
    'wins as the usual one until offers elsewhere are worth more than the error',
    { timeout: 300_000 },
    () => {
      const count = { usual: 0, other: 0, withOffers: 0 };
      for (let seed = 6551; seed < 6551 + runs(25); seed++) {
        // Only A publishes its prices, so they are also the guess for B. The offers of both are known.
        const { given } = withUnknown(seed, [1, 1], 'shop-b', 45);
        const atUsual = { ...given, usualChain: 'shop-b' };
        const { best, ranked, choice } = run(atUsual);
        const [a, b] = ['shop-a', 'shop-b'].map((chain) =>
          ranked.find((one) => one.chains[0] === chain)!,
        ) as [ShopOption, ShopOption];
        expect(b.estimatedCents / b.tillCents, `seed ${seed}`).toBeGreaterThan(0.5);
        const error = Math.round(priceError(a, b, given.priceMargin));
        const isAhead = b.scoreCents - a.scoreCents > error || b.foodCostCents - a.foodCostCents > error;
        if (best === b) {
          expect(b.scoreCents - a.scoreCents, `seed ${seed}`).toBeLessThanOrEqual(2 * error);
          if (choice === 'usual') count.usual++;
        } else {
          expect(isAhead, `seed ${seed}`).toBe(true);
          count.other++;
        }
        const quotes = given.quotes.filter((quote) => quote.basis !== 'offer' || quote.chain === 'shop-a');
        if (run({ ...atUsual, quotes }).best!.chains[0] === 'shop-a') count.withOffers++;
      }
      expect(count.usual).toBeGreaterThan(0);
      expect(count.other).toBeGreaterThan(0);
      expect(count.withOffers).toBeGreaterThan(0.8 * runs(25));
    },
  );

  it('may win by its offers, which are known', () => {
    let wins = 0;
    for (let seed = 6531; seed < 6531 + runs(10); seed++) {
      const { given } = withUnknown(seed, [1, 1, 1], 'shop-b', 45);
      const onlyHere = {
        ...given,
        quotes: given.quotes.filter((quote) => quote.basis !== 'offer' || quote.chain === 'shop-b'),
      };
      if (run(onlyHere).best!.chains[0] === 'shop-b') wins++;
    }
    expect(wins).toBeGreaterThan(runs(10) / 2);
  });
});

describe('a trip', () => {
  it('is not needed if everything is at home', { timeout: 300_000 }, () => {
    const count = runs(25);
    let found = 0;
    for (let seed = 6401; seed < 6401 + count; seed++) {
      const given = input(seed, { home: 0 });
      // A week that nobody mentions is hidden in the kitchen.
      const { ranked } = run({ ...given, stock: stockFor(given, weekOf(given), 1.5) });
      if (ranked.some((option) => option.chains.length === 0)) found++;
    }
    expect(found / count).toBeGreaterThanOrEqual(0.8);
  });

  it('is not needed for the week that is there if all of it is at home', () => {
    for (const seed of [6041, 6042, 6043]) {
      const given = input(seed, { home: 0 });
      const current = weekOf(given);
      const full = { ...given, stock: stockFor(given, current), current };
      const found = run({ ...full, thresholdCents: 100_000 });
      expect(found.trip).toBe('no');
      expect(found.best).toMatchObject({ chains: [], lines: [], tillCents: 0, coverage: null });
      expect(wrong(full, found.best!)).toEqual([]);
      // A dull week at home may still lose to a shop, but only by the whole threshold.
      const usual = run(full);
      const home = usual.ranked.find((option) => option.chains.length === 0)!;
      if (usual.trip !== 'no')
        expect(home.scoreCents - usual.best!.scoreCents).toBeGreaterThanOrEqual(full.thresholdCents);
    }
  });

  it('is needed for one missing food, and perhaps if nobody knows how much is left', () => {
    const given = input(6044, { home: 0 });
    const plan = weekOf(given);
    const stock = stockFor(given, plan);
    const missing = stock.find(
      ({ ingredientId }) =>
        !given.ingredients.get(ingredientId)!.stockUp &&
        given.ingredients.get(ingredientId)!.aisle === 'grains',
    )!;
    const settled = (rest: StockItem[]) => ({ ...settle(given, plan), stock: rest });
    expect(missing).toBeDefined();
    const rest = stock.filter((item) => item !== missing);
    expect(run(settled(stock)).trip).toBe('no');

    const without = run(settled(rest));
    expect(without.trip).toBe('yes');
    expect(without.best!.lines.map((line) => line.ingredientId)).toEqual([missing.ingredientId]);

    // `low` counts for nothing, but it is worth a look before going.
    const low = run(settled([...rest, { ...missing, level: 'low' }]));
    expect(low.trip).toBe('ifConfirmed');
    expect(low.best!.lines).toMatchObject([{ ingredientId: missing.ingredientId, confirm: true }]);
    const some = run(settled([...rest, { ...missing, grams: missing.grams / 2, level: 'some' }]));
    expect(some.trip).toBe('ifConfirmed');

    // Relying on a guess is not hidden.
    const plenty = run(settled([...rest, { ...missing, level: 'plenty' }]));
    expect(plenty.trip).toBe('no');
    expect(plenty.best!.toCheck).toEqual([missing.id]);
  });

  it('must be worth its threshold if there is a week without one', { timeout: 300_000 }, () => {
    let yes = 0;
    for (let seed = 6051; seed < 6051 + runs(10); seed++) {
      const given = input(seed, { home: 0 });
      // A dull week: everything in it has just been cooked.
      const plan = weekOf(given);
      const ids = plan.batches.map((batch) => batch.recipeId);
      const dull = {
        ...given,
        stock: stockFor(given, plan),
        current: plan,
        recentRecipes: ids,
        ratings: Object.fromEntries(ids.map((id) => [id, -1])),
        thresholdCents: 0,
      };
      const found = run(dull);
      const home = found.ranked.find((option) => option.chains.length === 0)!;
      const shop = found.ranked.find((option) => option.chains.length > 0)!;
      if (found.trip === 'no') expect(found.best).toBe(home);
      else {
        yes++;
        expect(found.best!.scoreCents).toBeLessThanOrEqual(home.scoreCents);
        const lead = home.scoreCents - found.best!.scoreCents;
        expect(run({ ...dull, thresholdCents: lead + 1 }).trip).toBe('no');
        expect(run({ ...dull, thresholdCents: lead }).trip).not.toBe('no');
      }
      expect(shop).toBeDefined();
    }
    expect(yes).toBeGreaterThan(0);
  });

  it('is left out for "use what is there"', () => {
    const weekly = input(6045, { home: 0 });
    const plan = weekOf(weekly);
    const given = { ...weekly, tripDay: null };
    const found = run({ ...given, stock: stockFor(weekly, plan), current: plan });
    expect(found).toMatchObject({ trip: 'no', unchecked: [], noWeek: [] });
    expect(chainsOf(found.ranked)).toEqual(['']);
    const nothing = run(given);
    expect(nothing.best).toBeNull();
    expect(nothing.ranked).toEqual([]);
  });

  it('brings what the week before left for it, in every shop', () => {
    const given = input(6046, { home: 0 });
    const ids: Id[] = ['basmati-rice', 'beef-mince'];
    const carried = ids.map((ingredientId) => ({ ingredientId, grams: 730, firstUse: TRIP }));
    const found = run({ ...given, carried });
    expect(found.ranked.length).toBe(3);
    for (const option of found.ranked) {
      for (const id of ids)
        expect(option.lines.find((line) => line.ingredientId === id)?.neededGrams, id).toBeGreaterThanOrEqual(
          730,
        );
      expect(wrong({ ...given, carried }, option)).toEqual([]);
    }
  });
});

describe('speciality items', () => {
  const has = (given: OptimiseInput, option: ShopOption, id: Id) =>
    option.plan.batches.some((batch) =>
      potOf(given.recipes, batch)!.items.some((row) => row.ingredientId === id),
    );

  it('are planned with only if they are at home or agreed, and what they would unlock is said', () => {
    const given = input(6061, { speciality: 1 });
    const stock = given.stock.filter((item) => item.ingredientId !== 'saffron');
    const without = { ...given, stock };
    const found = run(without);
    for (const option of found.ranked) expect(has(given, option, 'saffron')).toBe(false);
    const unlocked = [...given.recipes.values()].filter(
      (recipe) =>
        !recipe.retired &&
        recipe.items.some((row) => row.ingredientId === 'saffron') &&
        given.people.some((person) => allowedFor(recipe, person, given.ingredients)),
    );
    expect(unlocked.length).toBeGreaterThan(0);
    expect(found.blockedByStockUp).toEqual([{ ingredientId: 'saffron', recipes: unlocked.length }]);

    // With a second missing item the dishes that need both are not unlocked by either.
    const second = unlocked
      .flatMap((recipe) => recipe.items.map((row) => row.ingredientId))
      .find((id) => id !== 'saffron' && given.ingredients.get(id)!.stockUp)!;
    const both = run({ ...without, stock: stock.filter((item) => item.ingredientId !== second) });
    const only = unlocked.filter((recipe) => recipe.items.every((row) => row.ingredientId !== second));
    expect(both.blockedByStockUp.find((one) => one.ingredientId === 'saffron')?.recipes ?? 0).toBe(
      only.length,
    );
  });

  it('cost nothing here once they are agreed, and are on their own list', () => {
    const given = input(6062, { speciality: 1 });
    const plan = weekOf(given);
    const batch = plan.batches.find((one) =>
      given.recipes.get(one.recipeId)!.items.some((row) => given.ingredients.get(row.ingredientId)!.stockUp),
    )!;
    const id = given.recipes
      .get(batch.recipeId)!
      .items.find((row) => given.ingredients.get(row.ingredientId)!.stockUp)!.ingredientId;
    const settled = settle(given, plan);
    const agreed = run({
      ...settled,
      stock: given.stock.filter((item) => item.ingredientId !== id),
      stockUpTrip: [id],
    });
    const atHome = run(settled);
    expect(agreed.best!.stockUp.map((need) => need.ingredientId)).toContain(id);
    expect(agreed.best!.lines.map((line) => line.ingredientId)).not.toContain(id);
    expect(agreed.ranked.map((one) => [one.chains, one.foodCostCents])).toEqual(
      atHome.ranked.map((one) => [one.chains, one.foodCostCents]),
    );
  });
});

describe('the week that is found', () => {
  it('was compared with others in which two of its dishes change places', () => {
    /** Its dishes, and when each is cooked. */
    const dishesOf = (plan: WeekPlan) => plan.batches.map((batch) => `${batch.recipeId} ${batch.cookDate}`);
    const counts = [6075, 6076, 6077].map((seed) => {
      const tried = new Map<string, WeekPlan>();
      const judgeOf: Hooks['judgeOf'] = (world) => {
        const judge = createJudge(world);
        return {
          ...judge,
          judge: (...args) => {
            const found = judge.judge(...args);
            if (args[2].length > 0) tried.set(dishesOf(found.plan).sort().join(), found.plan);
            return found;
          },
        };
      };
      const best = run(input(seed, { shops: 1, home: 0 }), { ...SMALL, judgeOf }).best!.plan;
      const own = new Set(dishesOf(best));
      const names = (plan: WeekPlan) => plan.batches.map((batch) => batch.recipeId).sort();
      return [...tried.values()].filter((plan) => {
        const moved = dishesOf(plan).filter((dish) => !own.has(dish)).length;
        return moved === 2 && names(plan).join() === names(best).join();
      }).length;
    });
    // The search alone remembers four of them.
    expect(counts.reduce((sum, one) => sum + one, 0)).toBeGreaterThan(8);
  });
});

describe('if the search finds nothing that holds', () => {
  const refusing =
    (isRefused: (nth: number) => boolean): Hooks['judgeOf'] =>
    (world) => {
      const judge = createJudge(world);
      const bad = (one: ReturnType<Judge['judge']>) => ({
        ...one,
        isGood: false,
        errors: [{ code: 'dayOver', severity: 'error' as const }],
      });
      let nth = 0;
      return {
        ...judge,
        judge: (...args) => bad(judge.judge(...args)),
        judgePlan: (...args) => {
          const found = judge.judgePlan(...args);
          return isRefused(nth++) ? bad(found) : found;
        },
      };
    };
  const given = input(6071, { shops: 1, home: 0 });

  it('the starting week comes back, priced', () => {
    const found = run(given, { ...SMALL, judgeOf: refusing(() => false) });
    expect(found.noWeek).toEqual([]);
    expect(wrong(given, found.best!)).toEqual([]);
    const ids = (plan: WeekPlan) => plan.batches.map((batch) => `${batch.recipeId} ${batch.cookDate}`).sort();
    expect(ids(found.best!.plan)).toEqual(ids(weekOf(openWorld(inOrder(given)).week)));
  });

  it('then the next one, and then the shop has no week', () => {
    // The week without shopping asks for all of them first.
    const count = TIERS.small.patterns;
    const next = run(given, { ...SMALL, judgeOf: refusing((nth) => nth <= count) });
    expect(next.noWeek).toEqual([]);
    expect(wrong(given, next.best!)).toEqual([]);
    const none = run(given, { ...SMALL, judgeOf: refusing(() => true) });
    expect(none.best).toBeNull();
    expect(none.noWeek).toEqual([{ chain: 'shop-a', problems: [{ code: 'dayOver', severity: 'error' }] }]);
  });
});

describe('the emergency brake', () => {
  it(
    'may come between any two steps: the answer is marked, without a pair, and keeps the rules',
    { timeout: 300_000 },
    () => {
      const given = input(6081, { shops: 3, home: 0.3 });
      let steps = 0;
      run(given, { ...SMALL, isLate: () => (steps++, false) });
      expect(steps).toBeGreaterThan(30);
      for (let after = 0; after < steps; after += Math.ceil(steps / runs(40))) {
        let n = 0;
        const found = run(given, { ...SMALL, isLate: () => n++ >= after });
        expect(found).toMatchObject({ finished: false, pair: null, noWeek: [], notSearched: [] });
        expect(found.ranked.length, `after ${after}`).toBeGreaterThanOrEqual(3);
        for (const option of found.ranked) expect(wrong(given, option), `after ${after}`).toEqual([]);
      }
      expect(run(given).finished).toBe(true);
    },
  );

  it('never says that a shop has no week where nobody has looked for one yet', () => {
    const given = input(6082, { shops: 2, home: 0 });
    const atOnce: Hooks = { ...SMALL, isLate: () => true };
    const start = run(given, atOnce).ranked.find((one) => one.chains[0] === 'shop-a')!;
    // The one week that there is so far cannot be bought there.
    const { ingredientId } = start.lines[0]!;
    const less = { ...given, notSold: [{ chain: 'shop-a', ingredientId }] };
    const stopped = run(less, atOnce);
    expect(stopped).toMatchObject({ finished: false, noWeek: [], notSearched: ['shop-a'] });
    expect(chainsOf(stopped.ranked)).toEqual(['shop-b']);
    const found = run(less);
    expect(found).toMatchObject({ finished: true, noWeek: [], notSearched: [] });
    expect(chainsOf(found.ranked)).toEqual(['shop-a', 'shop-b']);
  });

  it('leaves no other shop surely dearer, as its week was perhaps only the first one', () => {
    const given = input(6083, { shops: 3, home: 0, known: [1, 1, 1], level: [0.7, 1, 1.3] });
    expect(run(given).others.map((one) => one.kind)).toEqual(['dearer', 'dearer']);
    const { best, others } = run(given, { ...SMALL, isLate: () => true });
    expect(best!.chains).toEqual(['shop-a']);
    expect(others).toMatchObject([
      { chain: 'shop-b', kind: 'unsure' },
      { chain: 'shop-c', kind: 'unsure' },
    ]);
    expect(others[0]!.foodCents).toBeGreaterThan(0);
  });
});

describe('planning again', () => {
  it('is never worse than the week that is there', () => {
    for (const seed of [6091, 6092, 6093]) {
      const given = input(seed, { shops: 2, home: 0.3 });
      const current = weekOf({ ...given, seed: seed + 99 });
      const world = run(settle(given, current));
      const found = run({ ...given, current });
      for (const option of found.ranked) {
        const same = world.ranked.find((one) => one.chains.join() === option.chains.join());
        if (same) expect(option.scoreCents).toBeLessThanOrEqual(same.scoreCents);
      }
      expect(found.best!.scoreCents).toBeLessThan(world.best!.scoreCents);
    }
  });

  it('in the middle of the week keeps what is past, and buys for the rest', () => {
    for (const seed of [6094, 6095, 6096, 6097]) {
      const given = input(seed, { shops: 2, home: 0.3 });
      const plan = weekOf(given);
      const today = addDays(given.weekStart, 2);
      const batches = plan.batches
        .filter((batch) => batch.cookDate < today)
        .map((batch) => ({ ...batch, cooked: true }));
      const ids = new Set(batches.map((batch) => batch.id));
      const later: OptimiseInput = {
        ...given,
        today,
        tripDay: addDays(today, 1),
        nextOpenDay: addDays(today, 1),
        coverage: given.coverage.map((row) => ({ ...row, validOn: addDays(today, 1) })),
        offers: given.offers.map((offer) => ({ ...offer, validTo: addDays(today, 2) })),
        stock: given.stock.filter((item) => item.useBy === null || item.useBy >= today),
        keep: { batches, meals: plan.meals.filter((meal) => ids.has(meal.batchId ?? '')) },
      };
      const found = run(later);
      expect(found.ranked.length + found.noWeek.length).toBeGreaterThanOrEqual(2);
      for (const option of found.ranked) expect(wrong(later, option), `seed ${seed}`).toEqual([]);
    }
  });
});

describe('food at home', () => {
  it('that will spoil is used more if it counts more', () => {
    let light = 0;
    let heavy = 0;
    for (let seed = 6201; seed < 6201 + runs(15); seed++) {
      const given = input(seed, { shops: 1, home: 0.5 });
      light += run({ ...given, spoilWeight: 0 }).best!.spoilingCents;
      heavy += run({ ...given, spoilWeight: 2 }).best!.spoilingCents;
    }
    expect(heavy).toBeLessThan(0.9 * light);
  });
});

describe('reprice', () => {
  const given = input(6301, { shops: 2 });
  const { best } = run(given);

  it('gives the same money for the same prices, and takes the same food from home', () => {
    for (let seed = 6301; seed < 6301 + runs(15); seed++) {
      const more = input(seed, { shops: 2, home: seed % 2 ? 0.1 : 0.6 });
      for (const option of run(more).ranked) expect(reprice(option, more, more.quotes)).toEqual(option);
    }
  });

  it('prices the same dishes at other prices', () => {
    const dearer = given.quotes.map((quote) => ({ ...quote, priceCents: quote.priceCents * 2 }));
    const found = reprice(best!, given, dearer);
    expect(found.plan).toEqual(best!.plan);
    expect(Math.abs(found.tillCents - 2 * best!.tillCents)).toBeLessThanOrEqual(best!.lines.length);
  });

  it('never takes an unknown price for nothing', () => {
    const gone = best!.lines[0]!.ingredientId;
    const quotes = given.quotes.filter((quote) => quote.ingredientId !== gone);
    expect(() => reprice(best!, given, quotes)).toThrow(gone);
  });
});
