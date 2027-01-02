// The order of work: patterns, a search in each shop, the exact check, and which shop it is then.
// See docs/plans/WP-9.md, sections 4 and 5.
import { rng } from '../domain/random.ts';
import type {
  Id,
  OfferCoverage,
  OptimiseInput,
  OptimiseResult,
  Problem,
  Recipe,
  ShopOption,
  WeekPlan,
} from '../domain/types.ts';
import { buildWeek } from '../logic/build.ts';
import { SLOTS } from '../logic/limits.ts';
import { mealKey } from '../logic/nutrition.ts';
import {
  byScore,
  chooseShop,
  compareFood,
  guessedLead,
  isSurelyBetter,
  ownGuessedLead,
  pairOf,
} from './choice.ts';
import { costOf, createJudge, keptIn, type Judge, type Judged } from './exact.ts';
import { createReasons, dishesOf } from './explain.ts';
import { inOrder } from './in-order.ts';
import {
  ALTERNATIVES,
  EXCHANGES,
  FIRST_LOOK,
  LOOKS_WITHOUT,
  MOST_SHOPS,
  PATTERN_FAILURES,
  REFUSALS,
  REMEMBERED,
  SOLVES,
  TIER,
  type Tier,
} from './limits.ts';
import { createModel, createState, patternOf, type Model, type Pattern, type State } from './model.ts';
import { addedBy, exchangesOf, search, setTo, type Week } from './search.ts';
import { openWorld, type World } from './world.ts';

export interface Hooks {
  /** Part of the work that is done, from 0 to 1. */
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
  /** The emergency brake; only the worker may look at a clock. */
  isLate?: () => boolean;
  tier?: Tier;
  solves?: { leading: number; other: number };
  /** For tests that need another judge. */
  judgeOf?: (world: World) => Judge;
}
export interface Compared {
  result: OptimiseResult;
  evaluations: number;
  /** Weeks that got their real portions and prices. */
  judged: number;
}

/** A remembered week and the pattern it belongs to. */
interface Found {
  pattern: number;
  week: Week;
}
interface Contender {
  /** Positions in the world's chains. */
  shops: number[];
  found: Found[];
  best: Settled | null;
  /** All good weeks, for two shops only: the one with the lowest score may save too little on food. */
  good: Settled[];
  /** Of the week that came closest, if none is good. */
  problems: Problem[];
  /** How often a dish on its day was the reason to refuse a week; -Infinity once a week with it was good. */
  refused: Map<string, number>;
}
interface Settled {
  judged: Judged;
  /** Its dishes; null for a week as `buildWeek` made it. */
  from: { pattern: number; chosen: readonly number[] } | null;
}

const byFound = (a: Found, b: Found): number =>
  a.week.score - b.week.score ||
  a.pattern - b.pattern ||
  (a.week.chosen.join() < b.week.chosen.join() ? -1 : a.week.chosen.join() > b.week.chosen.join() ? 1 : 0);

/** The most evaluations that the searches of one comparison take. */
export function mostEvaluations(tier: Tier, shops: number): number {
  const pairs = (shops * (shops - 1)) / 2;
  const patterns = tier.patterns + 2;
  return (
    tier.athome +
    LOOKS_WITHOUT * (shops + 2) * tier.again +
    shops * (patterns * tier.pattern + tier.shop + tier.pattern) +
    Math.min(2, shops) * tier.leading +
    (pairs > 0 ? pairs * tier.pair + tier.bestPair + 2 * tier.again : 0)
  );
}

export function compare(given: OptimiseInput, hooks: Hooks = {}): Compared {
  const { onProgress, signal, isLate = () => false, tier = TIER, solves = SOLVES } = hooks;
  const input = inOrder(given);
  const isUsual = !!input.useUsualPrices;
  const asked = input.onlyChain === undefined ? input.chains : [input.onlyChain];
  const statusOf = (chain: string): OfferCoverage['status'] =>
    input.coverage.find((row) => row.chain === chain && row.validOn === input.tripDay)?.status ?? 'unchecked';
  const isKnown = (chain: string) => isUsual || statusOf(chain) !== 'unchecked';
  const hasTrip = input.tripDay !== null;
  const empty: OptimiseResult = {
    best: null,
    runnerUp: null,
    ranked: [],
    others: [],
    choice: 'price',
    nearlySame: false,
    pair: null,
    trip: 'yes',
    basis: isUsual ? 'usual' : 'offers',
    finished: true,
    unchecked: hasTrip ? asked.filter((chain) => !isKnown(chain)) : [],
    couldBeCheaper: [],
    noWeek: [],
    notSearched: [],
    blockedByStockUp: [],
    problems: [],
  };
  if (input.chains.length > MOST_SHOPS) {
    const problem = {
      code: 'badInput',
      severity: 'error',
      actual: input.chains.length,
      limit: MOST_SHOPS,
    } as const;
    return { result: { ...empty, problems: [problem] }, evaluations: 0, judged: 0 };
  }

  const world = openWorld(input, hasTrip ? asked.filter(isKnown) : []);
  const { chains } = world;
  const judge = (hooks.judgeOf ?? createJudge)(world);

  // ---------------------------------------------------------------- work, counted and not timed
  const total = mostEvaluations(tier, chains.length);
  let evaluations = 0;
  let judgedCount = 0;
  let searches = 0;
  let finished = true;
  /** Whether there is time for one more step. */
  const goesOn = (): boolean => {
    signal?.throwIfAborted();
    onProgress?.(Math.min(0.95, evaluations / total));
    if (finished && isLate()) finished = false;
    return finished;
  };

  // ---------------------------------------------------------------- patterns
  const { patterns, starts, running, forHome, impossible } = patternsOf(world, judge, tier.patterns, goesOn);
  const models: Model[] = patterns.map((pattern) => createModel(world, pattern));
  const states = new Map<string, State>();
  const stateOf = (pattern: number, shops: readonly number[]): State => {
    const key = `${pattern}|${shops.join()}`;
    let state = states.get(key);
    if (!state) states.set(key, (state = createState(models[pattern]!, shops)));
    return state;
  };
  const contender = (shops: number[]): Contender => ({
    shops,
    found: [],
    best: null,
    good: [],
    problems: [],
    refused: new Map(),
  });
  const placeKey = (pattern: number, place: number, candidate: number): string =>
    `${pattern}|${place}|${candidate}`;
  const isAvoided = (one: Contender, pattern: number, place: number, candidate: number): boolean =>
    (one.refused.get(placeKey(pattern, place, candidate)) ?? 0) >= REFUSALS;
  const isPossible = (one: Contender, pattern: number, chosen: readonly number[]): boolean =>
    !chosen.some((candidate, place) => isAvoided(one, pattern, place, candidate));
  const remember = (one: Contender, more: readonly Found[]): void => {
    const all = new Map(one.found.map((found) => [`${found.pattern}|${found.week.chosen.join()}`, found]));
    for (const found of more) all.set(`${found.pattern}|${found.week.chosen.join()}`, found);
    one.found = [...all.values()]
      .filter(({ pattern, week }) => isPossible(one, pattern, week.chosen))
      .sort(byFound)
      .slice(0, REMEMBERED);
  };
  const look = (one: Contender, pattern: number, budget: number, start?: readonly number[]): void => {
    const state = stateOf(pattern, one.shops);
    const before = state.evaluations();
    const random = rng(Math.imul(input.seed, 31) + ++searches);
    const all = [...state.allowed];
    all.forEach((list, place) => {
      state.allowed[place] = list.filter((candidate) => !isAvoided(one, pattern, place, candidate));
    });
    const weeks = search(state, { evaluations: budget, random, ...(start && { start }) });
    all.forEach((list, place) => (state.allowed[place] = list));
    evaluations += state.evaluations() - before;
    remember(
      one,
      weeks.map((week) => ({ pattern, week })),
    );
  };
  const lookEverywhere = (one: Contender): void =>
    patterns.forEach((_, at) => {
      if ((at !== forHome || one.shops.length === 0) && goesOn()) look(one, at, tier.pattern, starts[at]);
    });
  /** Goes on with the best week so far. */
  const goDeeper = (one: Contender, budget: number): void => {
    const first = one.found[0];
    if (first && goesOn()) look(one, first.pattern, budget, first.week.chosen);
  };
  const inFront = (all: readonly Contender[]): Contender[] =>
    all
      .filter((one) => one.found.length > 0)
      .sort((a, b) => byFound(a.found[0]!, b.found[0]!) || a.shops[0]! - b.shops[0]!);

  // ---------------------------------------------------------------- the searches
  const atHome = contender([]);
  lookEverywhere(atHome);
  goDeeper(atHome, Math.max(0, tier.athome - patterns.length * tier.pattern));

  const singles = chains.map((_, at) => contender([at]));
  for (const one of singles) {
    lookEverywhere(one);
    goDeeper(one, tier.shop);
  }
  const first = inFront(singles)[0];
  if (first)
    for (const one of singles)
      if (one !== first && goesOn())
        look(one, first.found[0]!.pattern, tier.pattern, first.found[0]!.week.chosen);
  const leading = inFront(singles).slice(0, 2);
  for (const one of leading) goDeeper(one, tier.leading);

  const isComplete = (one: Contender): boolean =>
    !isUsual && one.shops.every((shop) => statusOf(chains[shop]!) === 'complete');
  /** Two shops of which all offers are known. */
  const pairs = chains
    .flatMap((_, a) => chains.slice(a + 1).map((_, more) => contender([a, a + 1 + more])))
    .filter((both) => input.onlyChain === undefined && isComplete(both));
  /** The one that is searched deeper. */
  let pair: Contender | null = null;
  const source = inFront(leading)[0];
  if (source && isComplete(source)) {
    const { pattern, week } = source.found[0]!;
    for (const both of pairs) if (goesOn()) look(both, pattern, tier.pair, week.chosen);
    pair = inFront(pairs)[0] ?? null;
    if (pair) {
      goDeeper(pair, tier.bestPair);
      // So that the saving of two shops is not the luck of a longer search.
      const { pattern: same, week: start } = pair.found[0]!;
      for (const one of leading) if (goesOn()) look(one, same, tier.again, start.chosen);
    }
  }

  // ---------------------------------------------------------------- the exact check
  const tried = new Set<string>();
  /** Takes a week if it is good and cheaper than what is there. */
  const consider = (one: Contender, found: Settled): void => {
    const { plan, priced, isGood, errors } = found.judged;
    if (isGood && one.shops.length === 2) one.good.push(found);
    if (isGood && one.best && costOf(found.judged) >= costOf(one.best.judged)) return;
    // No week is taken that the validator of all other plans has not seen.
    const broken = isGood ? judge.rules(plan) : [...errors, ...priced.problems];
    if (broken.length === 0) one.best = found;
    else if (one.problems.length === 0 || broken.length < one.problems.length) one.problems = broken;
  };
  /** Which dish a week was refused for. The quick amounts do not see it, so all their best weeks may have it. */
  const learn = (one: Contender, pattern: number, chosen: readonly number[], judged: Judged): void => {
    const { places } = patterns[pattern]!;
    if (judged.isGood) {
      chosen.forEach((candidate, place) => one.refused.set(placeKey(pattern, place, candidate), -Infinity));
      return;
    }
    const why = [...judged.priced.problems, ...judged.errors].find(
      ({ severity, recipeId }) => severity === 'error' && recipeId !== undefined,
    );
    if (!why) return;
    const place = places.findIndex(({ candidates }, at) => {
      const { dish, cookDays } = candidates[chosen[at]!]!;
      return (
        dish.recipe.id === why.recipeId &&
        (!why.date || cookDays.some((day) => world.dateOf(day) === why.date))
      );
    });
    if (place < 0) return;
    const key = placeKey(pattern, place, chosen[place]!);
    one.refused.set(key, (one.refused.get(key) ?? 0) + 1);
  };
  /** Judges these dishes, and takes them if they are better. True if there was something to work out. */
  const tryWeek = (one: Contender, pattern: number, chosen: readonly number[]): boolean => {
    const key = `${one.shops.join()}|${pattern}|${chosen.join()}`;
    if (tried.has(key)) return false;
    tried.add(key);
    judgedCount++;
    const judged = judge.judge(patterns[pattern]!, chosen, one.shops);
    learn(one, pattern, chosen, judged);
    consider(one, { judged, from: { pattern, chosen } });
    return true;
  };
  const tryPlan = (one: Contender, { plan }: { plan: WeekPlan }): void => {
    judgedCount++;
    consider(one, { judged: judge.judgePlan(plan, one.shops), from: null });
  };
  /** No day misses its calories. */
  const isMet = ({ judged }: Settled): boolean => judged.missed === 0;
  const settle = (one: Contender, most: number, isLeading: boolean): void => {
    let left = most;
    const take = (from: number, to: number): void => {
      for (const { pattern, week } of one.found.slice(from, to)) {
        if (left <= 0 || (one.best && ((!isLeading && isMet(one.best)) || !goesOn()))) break;
        if (!isPossible(one, pattern, week.chosen)) continue;
        if (tryWeek(one, pattern, week.chosen)) left--;
      }
    };
    /** Exchanges dishes as long as that makes the real week cheaper. */
    const refine = (): void => {
      while (one.best?.from && left > 0 && goesOn()) {
        const now = one.best;
        const { pattern, chosen } = one.best.from;
        const state = stateOf(pattern, one.shops);
        const before = state.evaluations();
        for (const week of neighbours(state, chosen)) {
          if (left <= 0) break;
          if (!isPossible(one, pattern, week)) continue;
          if (tryWeek(one, pattern, week)) left--;
          if (one.best !== now) break;
        }
        evaluations += state.evaluations() - before;
        if (one.best === now) break;
      }
    };
    take(0, FIRST_LOOK);
    for (let n = 0; n < LOOKS_WITHOUT && left > 0 && goesOn(); n++) {
      const first = one.found[0];
      if (!first || one.found.every(({ pattern, week }) => isPossible(one, pattern, week.chosen))) break;
      look(one, first.pattern, tier.again, first.week.chosen);
      take(0, FIRST_LOOK);
    }
    if (isLeading || !one.best || !isMet(one.best)) {
      if (isLeading) refine();
      const before = one.best;
      take(FIRST_LOOK, REMEMBERED);
      if (isLeading && one.best !== before) refine();
    }
    // The week that is there already, and the one made for the food at home, count as they are.
    const asTheyAre = one.shops.length === 0 ? [running, forHome] : [running];
    for (const at of asTheyAre) if (at >= 0) tryPlan(one, patterns[at]!);
    // The weeks that `buildWeek` found are valid; perhaps one of them can be bought here.
    for (const pattern of patterns) if (!one.best) tryPlan(one, pattern);
  };

  /** What is good in one place, tried in another one. */
  const tryIn = (one: Contender, { from, judged }: Settled): void => {
    if (from) tryWeek(one, from.pattern, from.chosen);
    else tryPlan(one, judged);
  };

  settle(atHome, solves.leading, true);
  for (const one of leading) settle(one, solves.leading, true);
  for (const one of singles) if (!leading.includes(one)) settle(one, solves.other, false);
  // So that no shop loses by a shorter search.
  for (const other of leading)
    if (other.best?.from) for (const one of singles) if (one !== other && goesOn()) tryIn(one, other.best);
  /** Two shops are never worse than one of them: each best week of one shop, simply bought in two. */
  const buyInTwo = (weeks: readonly (Settled | null)[]): void => {
    for (const both of pairs) for (const week of weeks) if (week && goesOn()) tryIn(both, week);
  };
  const before = singles.map(({ best }) => best);
  buyInTwo(before);
  if (pair && finished) {
    settle(pair, solves.leading, true);
    if (pair.best?.from) for (const one of singles) if (goesOn()) tryIn(one, pair.best);
    buyInTwo(singles.map(({ best }) => best).filter((best) => !before.includes(best)));
  }
  // A week for which nothing has to be bought needs no shop.
  for (const one of singles) {
    const found = one.best;
    if (found?.from && found.judged.priced.lines.length === 0)
      tryWeek(atHome, found.from.pattern, found.from.chosen);
  }

  // ---------------------------------------------------------------- the answer
  const reasonsFor = createReasons(world);
  const warnings = new Map<ShopOption, Problem[]>();
  const withoutReasons = ({ judged }: Settled, at: readonly number[]): ShopOption =>
    toOption(world, judged, at, isUsual ? null : statusOf);
  const withReasons = ({ judged }: Settled, at: readonly number[], option: ShopOption): ShopOption => ({
    ...option,
    meals: reasonsFor(judged.plan, judged.priced, at, keptIn(world, judged.plan)),
  });
  const optionOf = ({ best, shops: at }: Contender): ShopOption[] => {
    if (!best) return [];
    const option = withReasons(best, at, withoutReasons(best, at));
    warnings.set(option, best.judged.priced.problems);
    return [option];
  };
  const shops = singles.flatMap(optionOf).sort(byScore);
  const home = optionOf(atHome)[0] ?? null;
  const without = singles
    .filter((one) => !one.best)
    .map((one) => ({ chain: chains[one.shops[0]!]!, problems: one.problems }));
  const guessOf = (option: ShopOption, other: ShopOption): number => guessedLead(world, option, other);
  const ownGuessOf = (option: ShopOption, other: ShopOption): number => ownGuessedLead(world, option, other);
  const chosen = chooseShop(shops, input, guessOf, ownGuessOf);
  const needsTrip =
    !home || (chosen !== null && chosen.option.scoreCents <= home.scoreCents - input.thresholdCents);
  const best = needsTrip ? (chosen?.option ?? null) : home;
  const ranked = [...shops, ...(home ? [home] : [])].sort(byScore);
  const runnerUp = input.onlyChain === undefined ? (ranked.find((option) => option !== best) ?? null) : null;
  // A search that was stopped may have found a far too dear week there: only a cheaper one says something.
  const others =
    needsTrip && best
      ? shops
          .filter((option) => option !== best)
          .map((option) => compareFood(best, option, input, guessOf))
          .map((one) => (finished || one.kind === 'cheaper' ? one : { ...one, kind: 'unsure' as const }))
      : [];
  /** The cheapest week in two shops that is worth it, and misses no more calories than the one in one shop. */
  const pairFor = (single: ShopOption): OptimiseResult['pair'] => {
    const { missed } = singles.find(({ shops: [at] }) => chains[at!] === single.chains[0])!.best!.judged;
    const all = pairs
      .flatMap(({ good, shops: at }) => good.map((week) => ({ week, at, option: withoutReasons(week, at) })))
      .filter(({ week }) => week.judged.missed <= missed)
      .sort((a, b) => byScore(a.option, b.option));
    for (const { week, at, option } of all) {
      const found = pairOf(option, single, shops[0]!, input, guessOf);
      if (found && judge.rules(option.plan).length === 0)
        return { ...found, option: withReasons(week, at, option) };
    }
    return null;
  };
  const problems = [
    ...world.problems(),
    ...(best ? warnings.get(best)! : []),
    ...(ranked.length === 0 ? impossible : []),
  ];
  onProgress?.(1);
  return {
    result: {
      ...empty,
      best,
      runnerUp,
      ranked,
      others,
      choice: needsTrip && chosen ? chosen.choice : 'price',
      nearlySame:
        !!best &&
        !!runnerUp &&
        others.some((one) => one.chain === runnerUp.chains[0] && one.kind === 'same') &&
        !isSurelyBetter(best, runnerUp, input, guessOf),
      pair: finished && needsTrip && best ? pairFor(best) : null,
      trip: !needsTrip
        ? 'no'
        : best && best.lines.length > 0 && best.lines.every((line) => line.confirm)
          ? 'ifConfirmed'
          : 'yes',
      finished,
      couldBeCheaper: shops
        .filter((option) => option !== best && option.coverage === 'partial')
        .map((option) => option.chains[0]!),
      noWeek: finished ? without : [],
      notSearched: finished ? [] : without.map((one) => one.chain),
      blockedByStockUp: world.blockedByStockUp,
      problems,
    },
    evaluations,
    judged: judgedCount,
  };
}

/** The week with one other dish, or with two that change places; first what the quick amounts like best. */
function neighbours(state: State, chosen: readonly number[]): number[][] {
  setTo(state, chosen);
  const swaps: { more: number; place: number; candidate: number }[] = [];
  chosen.forEach((before, place) => {
    state.take(place);
    const now = state.added(place, before);
    const others = state.allowed[place]!.filter((candidate) => candidate !== before)
      .map((candidate) => ({ more: state.added(place, candidate) - now, place, candidate }))
      .sort((a, b) => a.more - b.more || a.candidate - b.candidate);
    swaps.push(...others.slice(0, ALTERNATIVES));
    state.put(place, before);
  });
  const weeks = swaps.map(({ more, place, candidate }) => ({
    more,
    week: chosen.map((one, at) => (at === place ? candidate : one)),
  }));
  const exchanged = exchangesOf(
    state,
    chosen.map((_, place) => place),
  ).map((exchange) => {
    const { places, candidates } = exchange;
    const week = chosen.map((one, at) => candidates[places.indexOf(at)] ?? one);
    return { more: addedBy(state, exchange), week };
  });
  return [...weeks, ...exchanged.sort((a, b) => a.more - b.more).slice(0, EXCHANGES)]
    .sort((a, b) => a.more - b.more || (a.week.join() < b.week.join() ? -1 : 1))
    .map(({ week }) => week);
}

// ---------------------------------------------------------------- patterns

function patternsOf(world: World, judge: Judge, most: number, goesOn: () => boolean) {
  const { week, input } = world;
  const patterns: Pattern[] = [];
  const starts: (number[] | undefined)[] = [];
  const known = new Set<string>();
  let impossible: Problem[] = [];
  const keysOf = (plan: WeekPlan): string =>
    JSON.stringify([
      plan.meals.map((meal) => `${mealKey(meal)}|${meal.kind}`).sort(),
      plan.guests.map((guest) => `${guest.date}|${guest.slot}|${guest.servings}`).sort(),
    ]);
  let meals: string | null = null;
  /** `hasDishes`: its dishes are a start, and it is never left out. */
  const add = (plan: WeekPlan, hasDishes: boolean): number => {
    const pattern = patternOf(world, plan);
    const key = JSON.stringify([
      pattern.fixed,
      pattern.places.map(({ kind, slot, meals: own, first }) => [kind, slot, own, first]),
    ]);
    if (known.has(key) && !hasDishes) return -1;
    known.add(key);
    starts.push(hasDishes ? dishesOf(world, pattern) : undefined);
    return patterns.push(pattern) - 1;
  };
  let failures = 0;
  for (let n = 0; n < most; n++) {
    // Without any week there is nothing to return, so the first one is always made.
    if (n > 0 && !goesOn()) break;
    const built = buildWeek({ ...week, seed: input.seed + n * 7919 });
    if ('plan' in built) {
      meals ??= keysOf(built.plan);
      add(built.plan, false);
      continue;
    }
    if (impossible.length === 0) impossible = built.impossible;
    if (built.proven || (++failures >= PATTERN_FAILURES && patterns.length === 0)) break;
  }
  const { current } = input;
  let running = -1;
  if (current && judge.rules(current).length === 0 && (meals === null || keysOf(current) === meals))
    running = add(current, true);
  let forHome = -1;
  const madeAtHome = dishesAtHome(world);
  if (madeAtHome && goesOn()) {
    const built = buildWeek({ ...week, recipes: madeAtHome });
    if ('plan' in built && (meals === null || keysOf(built.plan) === meals)) forHome = add(built.plan, true);
  }
  return { patterns, starts, running, forHome, impossible };
}

/** Least different dishes of a slot with which a week can be made. */
const ENOUGH_FOR_A_WEEK = { breakfast: 1, lunch: 1, dinner: 3, snack: 1 } as const;
/** Part of the written recipe that a small portion for one person takes. */
const SMALL_PORTION = 0.25;

/** The recipes with all others out of choice but those for which there is food at home; null if too few. */
function dishesAtHome(world: World): ReadonlyMap<Id, Recipe> | null {
  const { week, lotsOf } = world;
  const atHome = new Map<Id, number>();
  for (const [id, lots] of lotsOf) {
    const grams = lots.reduce((sum, lot) => sum + lot.grams, 0);
    // A lactose-free version serves where the recipe names the ordinary food.
    for (const name of [id, week.ingredients.get(id)!.versionOf])
      if (name !== undefined) atHome.set(name, (atHome.get(name) ?? 0) + grams);
  }
  const agreed = new Set(world.input.stockUpTrip);
  const counts = { breakfast: 0, lunch: 0, dinner: 0, snack: 0 };
  const recipes = new Map<Id, Recipe>();
  for (const [id, recipe] of week.recipes) {
    const isPossible = recipe.items.every(
      ({ ingredientId, grams }) =>
        agreed.has(ingredientId) ||
        (atHome.get(ingredientId) ?? 0) >=
          (SMALL_PORTION * grams) / week.ingredients.get(ingredientId)!.edibleShare,
    );
    recipes.set(id, isPossible ? recipe : { ...recipe, retired: true });
    if (isPossible && !recipe.retired) for (const slot of recipe.slots) counts[slot]++;
  }
  const isEnough = week.people.every(({ slotShares }) =>
    SLOTS.every((slot) => slotShares[slot] === 0 || counts[slot] >= ENOUGH_FOR_A_WEEK[slot]),
  );
  return isEnough ? recipes : null;
}

// ---------------------------------------------------------------- one option

/** All but the reasons of its meals, which take longer than the rest. */
function toOption(
  world: World,
  { plan, priced }: Judged,
  shops: readonly number[],
  statusOf: ((chain: string) => OfferCoverage['status']) | null,
): ShopOption {
  const { input, chains } = world;
  const mine = shops.map((shop) => chains[shop]!);
  return {
    chains: mine,
    plan: { ...plan, shoppingDay: input.shoppingDay },
    lines: priced.lines,
    foodCostCents: priced.foodCostCents,
    tillCents: priced.tillCents,
    estimatedCents: priced.estimatedCents,
    spoilingCents: priced.spoilingCents,
    scoreCents: priced.scoreCents,
    freezerUsed: priced.freezerUsed,
    later: priced.later,
    laterCents: priced.laterCents,
    stockUp: priced.stockUp,
    unusedStock: priced.unusedStock,
    toCheck: priced.toCheck,
    coverage:
      !statusOf || mine.length === 0
        ? null
        : mine.every((chain) => statusOf(chain) === 'complete')
          ? 'complete'
          : 'partial',
    meals: [],
  };
}
