// privacy: sample-data
import { describe, expect, it } from 'vitest';
import { rng } from '../domain/random.ts';
import { buildWeek } from '../logic/build.ts';
import { BROKEN, REPEATED } from './limits.ts';
import { createModel, createState, patternOf, planOf, tasteOf } from './model.ts';
import { setTo } from './search.ts';
import { invented, type Setting } from './test/data.ts';
import { openWorld } from './world.ts';

function open(seed: number, setting: Setting = {}) {
  const world = openWorld(invented(seed, setting).input);
  const built = buildWeek(world.week);
  if (!('plan' in built)) throw new Error(`No week for seed ${seed}`);
  const pattern = patternOf(world, built.plan, true);
  return { world, pattern, model: createModel(world, pattern) };
}

describe('the quick score', () => {
  it('is the same after a thousand swaps as worked out afresh', () => {
    for (const seed of [2001, 2002, 2003]) {
      const { model } = open(seed, { home: 0.5 });
      const random = rng(seed);
      const any = () => state.allowed.map((list) => list[Math.floor(random() * list.length)]!);
      const state = createState(model, [0, 2]);
      setTo(state, any());
      for (let n = 0; n < 1000; n++) {
        const place = Math.floor(random() * model.places.length);
        const next = any()[place]!;
        const before = state.score();
        const old = state.chosen[place]!;
        state.take(place);
        const change = state.added(place, next) - state.added(place, old);
        state.put(place, next);
        if (n % 20 === 0) expect(state.score() - before).toBeCloseTo(change, 5);
      }
      const fresh = createState(model, [0, 2]);
      setTo(fresh, state.chosen);
      expect(state.score()).toBe(fresh.score());
      expect(state.room()).toBe(fresh.room());
    }
  });

  it('stops early only for dishes that are not better', () => {
    for (const seed of [2004, 2005, 2006, 2007]) {
      const { model } = open(seed, { home: 0.6 });
      const state = createState(model, [1]);
      const random = rng(seed);
      setTo(
        state,
        state.allowed.map((list) => list[Math.floor(random() * list.length)]!),
      );
      for (let place = 0; place < model.places.length; place++) {
        state.take(place);
        const all = state.allowed[place]!.map((candidate) => state.added(place, candidate));
        const limit = [...all].sort((a, b) => a - b)[3]!;
        state.allowed[place]!.forEach((candidate, n) => {
          const found = state.added(place, candidate, limit);
          if (all[n]! < limit) expect(found).toBe(all[n]);
          else expect(found).toBeGreaterThanOrEqual(limit);
        });
        state.put(place, state.allowed[place]![0]!);
      }
    }
  });
});

describe('a pattern', () => {
  it('has a place for every meal, and its dishes give a week with the same meals', () => {
    for (const seed of [2011, 2012, 2013, 2014]) {
      const { world, pattern, model } = open(seed);
      const state = createState(model, [0]);
      const plan = planOf(
        world,
        pattern,
        state.allowed.map((list) => list[0]!),
      );
      const keys = (meals: typeof plan.meals) =>
        meals.map((meal) => `${meal.personId}|${meal.date}|${meal.slot}|${meal.kind}`).sort();
      expect(keys(plan.meals)).toEqual(keys(pattern.plan.meals));
      expect(new Set(plan.batches.map((batch) => batch.id)).size).toBe(plan.batches.length);
    }
  });

  it('cooks a breakfast that does not last once a day, and one that lasts once for two days', () => {
    const { pattern } = open(2015);
    const small = pattern.places.filter((place) => place.kind === 'small');
    const pairs = small.filter((place) => new Set(place.meals.map((meal) => meal.day)).size === 2);
    expect(pairs.length).toBeGreaterThan(3);
    const all = pairs.flatMap((place) => place.candidates.map((candidate) => ({ place, candidate })));
    const fresh = all.filter(({ candidate }) => candidate.dish.recipe.leftovers.days === 0);
    const lasting = all.filter(({ candidate }) => candidate.dish.recipe.leftovers.days > 0);
    expect(fresh.length).toBeGreaterThan(0);
    expect(lasting.length).toBeGreaterThan(0);
    expect(
      fresh.every(
        ({ place, candidate }) => candidate.cookDays.length === 2 && candidate.cookDays[1] === place.last,
      ),
    ).toBe(true);
    expect(lasting.every(({ candidate }) => candidate.cookDays.length === 1)).toBe(true);
  });

  it('counts a dinner that is there twice, and a dish on a fifth day, as broken rules', () => {
    const { pattern, model } = open(2016);
    const state = createState(model, [0]);
    const mains = pattern.places.flatMap((place, at) => (place.kind === 'main' ? [at] : []));
    const ids = (at: number) => pattern.places[at]!.candidates.map(({ dish }) => dish.id);
    const [a, b] = mains as [number, number];
    const id = ids(a).find((one) => ids(b).includes(one))!;
    setTo(
      state,
      state.chosen.map((_, at) => (at === a ? ids(a).indexOf(id) : -1)),
    );
    const again = state.added(b, ids(b).indexOf(id));
    state.take(a);
    const once = state.added(b, ids(b).indexOf(id));
    expect(again - once).toBeGreaterThan(BROKEN - 300);

    const breakfasts = pattern.places.flatMap((place, at) => (place.slot === 'breakfast' ? [at] : []));
    const dish = pattern.places[breakfasts[0]!]!.candidates.find((one) =>
      breakfasts.every((at) => pattern.places[at]!.candidates.some((other) => other.dish === one.dish)),
    )!;
    const at = (place: number) =>
      pattern.places[place]!.candidates.findIndex((one) => one.dish === dish.dish);
    const costs = breakfasts.map((place) => {
      const cost = state.added(place, at(place));
      state.put(place, at(place));
      return cost;
    });
    // Days 1 and 2, 3 and 4 are allowed; 5 and 6, and 7 are too many.
    expect(costs[1]! - costs[0]!).toBeLessThan(BROKEN);
    expect(costs[2]! - costs[0]!).toBeGreaterThan(2 * BROKEN - 500);
  });

  it('takes two versions of a recipe for one dish', () => {
    const { input } = invented(2016);
    const [id, recipe] = [...input.recipes].find(
      ([, one]) => one.slots.includes('breakfast') && one.leftovers.days > 0,
    )!;
    const more = [true, false].map((isVersion) => {
      const own = { ...recipe, id: 'own-version', ...(isVersion && { rootId: id }) };
      const world = openWorld({ ...input, recipes: new Map([...input.recipes, [own.id, own]]) });
      const built = buildWeek(world.week);
      if (!('plan' in built)) throw new Error('No week');
      const pattern = patternOf(world, built.plan, true);
      const state = createState(createModel(world, pattern), [0]);
      const at = (place: number, wanted: string) =>
        pattern.places[place]!.candidates.findIndex(({ dish }) => dish.recipe.id === wanted);
      const [a, b] = pattern.places.flatMap((_, place) => (at(place, own.id) >= 0 ? [place] : []));
      state.put(a!, at(a!, id));
      return state.added(b!, at(b!, own.id)) - tasteOf(own, world);
    });
    expect(more[0]! - more[1]!).toBeCloseTo(REPEATED, 6);
  });
});
