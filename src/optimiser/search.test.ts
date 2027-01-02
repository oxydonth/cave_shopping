// privacy: sample-data
// The search against trying everything, and against a much longer search.
import { describe, expect, it } from 'vitest';
import { rng } from '../domain/random.ts';
import { buildWeek } from '../logic/build.ts';
import { createModel, createState, patternOf, type Model, type State } from './model.ts';
import { addedBy, exchangesOf, search, setTo } from './search.ts';
import { invented, type Setting } from './test/data.ts';
import { openWorld } from './world.ts';

const IS_FULL = import.meta.env.SIM_SIZE !== 'small';

function modelOf(seed: number, setting: Setting = {}): Model {
  const world = openWorld(invented(seed, setting).input);
  const built = buildWeek(world.week);
  if (!('plan' in built)) throw new Error(`No week for seed ${seed}`);
  return createModel(world, patternOf(world, built.plan));
}
const pick = <T>(from: readonly T[], count: number, random: () => number): T[] => {
  const rest = [...from];
  return Array.from({ length: Math.min(count, rest.length) }, () =>
    rest.splice(Math.floor(random() * rest.length), 1),
  ).flat();
};

/** The lowest score of all combinations of these places. */
function tryAll(state: State, places: readonly number[]): { score: number; chosen: number[] } {
  let least = Infinity;
  let chosen: number[] = [];
  const go = (n: number, sum: number): void => {
    const place = places[n]!;
    for (const candidate of state.allowed[place]!) {
      const now = sum + state.added(place, candidate);
      if (n === places.length - 1) {
        if (now >= least) continue;
        least = now;
        chosen = state.chosen.map((one, at) => (at === place ? candidate : one));
        continue;
      }
      state.put(place, candidate);
      go(n + 1, now);
      state.take(place);
    }
  };
  go(0, state.score());
  return { score: least, chosen };
}

describe('the search', () => {
  it.each(IS_FULL ? [1001, 1041, 1081, 1121, 1161] : [1001])(
    'finds the cheapest week of all, from %i',
    (from) => {
      const gaps: number[] = [];
      for (let seed = from; seed < from + (IS_FULL ? 40 : 30); seed++) {
        const model = modelOf(seed, { shops: 2 });
        const random = rng(seed);
        const whole = createState(model, [0, 1]);
        const week = search(whole, { evaluations: 5_000, random })[0]!;
        const places = pick(
          model.places.map((_, at) => at),
          5,
          random,
        );
        // Few dishes for each place, and not those that the first search liked.
        const small = createState(model, [seed % 2]);
        for (const place of places)
          small.allowed[place] = pick(small.allowed[place]!, 8, random).sort((a, b) => a - b);
        const locked = new Set(model.places.map((_, at) => at).filter((at) => !places.includes(at)));
        for (const place of locked)
          if (!small.allowed[place]!.includes(week.chosen[place]!))
            small.allowed[place]!.push(week.chosen[place]!);
        const start = week.chosen.map((one, at) => (locked.has(at) ? one : -1));
        setTo(small, start);
        const fixed = small.score();
        const best = tryAll(small, places);
        setTo(small, best.chosen);
        expect(small.score()).toBeCloseTo(best.score, 6);

        const found = search(createdLike(small), {
          evaluations: 30_000,
          random: rng(seed + 1),
          start,
          locked,
        })[0]!;
        expect(found.score).toBeGreaterThanOrEqual(best.score - 1e-6);
        if (best.score - fixed >= 200) gaps.push((found.score - best.score) / (best.score - fixed));
      }
      expect(gaps.length).toBeGreaterThan(15);
      expect(Math.max(...gaps)).toBeLessThan(0.02);
    },
  );

  it.each(IS_FULL ? [1301, 1311] : [1301])('comes close to a search eight times as long, from %i', (from) => {
    const gaps: number[] = [];
    for (let seed = from; seed < from + (IS_FULL ? 8 : 4); seed++) {
      const model = modelOf(seed);
      const [short, long] = [120_000, 1_000_000].map(
        (evaluations) => search(createState(model, [0]), { evaluations, random: rng(seed) })[0]!.score,
      );
      gaps.push(Math.max(0, short! - long!) / long!);
    }
    expect(gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length).toBeLessThan(0.02);
    // Of 30 weeks one is 8.2% dearer, the others at most 3.4%.
    expect(Math.max(...gaps)).toBeLessThan(0.09);
  });

  it('keeps to its evaluations, and gives the same week again', () => {
    const model = modelOf(1401);
    const run = () => {
      const state = createState(model, [0]);
      const weeks = search(state, { evaluations: 7_000, random: rng(3) });
      return { weeks, evaluations: state.evaluations() };
    };
    const once = run();
    expect(run()).toEqual(once);
    expect(once.evaluations).toBeLessThanOrEqual(7_000);
    expect(once.evaluations).toBeGreaterThan(6_000);
    const scores = once.weeks.map((week) => week.score);
    expect(scores).toEqual([...scores].sort((a, b) => a - b));
    expect(new Set(once.weeks.map((week) => week.chosen.join())).size).toBe(once.weeks.length);
  });

  it('ends with a week in which neither another dish nor two that change places cost less', () => {
    let count = 0;
    for (let seed = 1501; seed < 1501 + (IS_FULL ? 20 : 5); seed++) {
      const model = modelOf(seed, { home: seed % 2 ? 0.6 : 0.1 });
      const state = createState(model, [0]);
      const week = search(state, { evaluations: 40_000, random: rng(seed) })[0]!;
      setTo(state, week.chosen);
      const places = model.places.map((_, at) => at);
      for (const place of places) {
        const before = state.chosen[place]!;
        state.take(place);
        const now = state.added(place, before);
        for (const candidate of state.allowed[place]!)
          expect(state.added(place, candidate)).toBeGreaterThanOrEqual(now - 1e-6);
        state.put(place, before);
      }
      for (const exchange of exchangesOf(state, places)) {
        count++;
        const more = addedBy(state, exchange);
        expect(more).toBeGreaterThanOrEqual(-1e-6);
        // What it says is what the whole week costs then, and the state is as it was.
        expect(state.chosen).toEqual(week.chosen);
        const { places: both, candidates } = exchange;
        const other = createState(model, [0]);
        setTo(
          other,
          week.chosen.map((one, at) => candidates[both.indexOf(at)] ?? one),
        );
        expect(other.score()).toBeCloseTo(week.score + more, 4);
      }
      expect(state.score()).toBeCloseTo(week.score, 6);
    }
    expect(count).toBeGreaterThan(IS_FULL ? 400 : 100);
  }, 120_000);

  it('finds nothing where a place has no dish', () => {
    const state = createState(modelOf(1402), [0]);
    state.allowed[2] = [];
    expect(search(state, { evaluations: 1_000, random: rng(1) })).toEqual([]);
  });
});

/** A state of its own with the same dishes allowed. */
function createdLike(state: State): State {
  const copy = createState(state.model, state.shops);
  state.allowed.forEach((list, place) => (copy.allowed[place] = [...list]));
  return copy;
}
