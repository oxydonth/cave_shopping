// Repeated local search: start with what adds least, exchange single dishes until nothing gets better,
// shake a few places and go on. Work is counted in evaluations, never in seconds.
import { ACCEPT_WORSE, REMEMBERED, SHAKE } from './limits.ts';
import type { State } from './model.ts';

export interface Week {
  score: number;
  /** By place, the position of the candidate. */
  chosen: number[];
}
export interface SearchOptions {
  evaluations: number;
  random: () => number;
  /** A week to begin with; -1 = still to be chosen. */
  start?: readonly number[];
  /** Places that are not touched. */
  locked?: ReadonlySet<number>;
  remember?: number;
}

const EPSILON = 1e-6;
const byScore = (a: Week, b: Week): number =>
  a.score - b.score || (a.chosen.join() < b.chosen.join() ? -1 : 1);

/** Brings a state to these dishes; -1 = none. */
export function setTo(state: State, chosen: readonly number[]): void {
  chosen.forEach((candidate, place) => {
    if (state.chosen[place] === candidate) return;
    if (state.chosen[place]! >= 0) state.take(place);
    if (candidate >= 0) state.put(place, candidate);
  });
}

/** Two places, and the dish of each one as it is called in the other. */
export interface Exchange {
  places: [number, number];
  candidates: [number, number];
}
/** All pairs of places whose dishes are possible in the other one as well. */
export function exchangesOf({ model, allowed, chosen }: State, free: readonly number[]): Exchange[] {
  const nameAt = (place: number): string | undefined =>
    model.places[place]!.candidates[chosen[place]!]?.dish.recipe.id;
  const candidateAt = (place: number, name: string | undefined): number | undefined =>
    allowed[place]!.find((n) => model.places[place]!.candidates[n]!.dish.recipe.id === name);
  return free.flatMap((a, n) =>
    free.slice(n + 1).flatMap((b): Exchange[] => {
      const [one, other] = [nameAt(a), nameAt(b)];
      if (one === undefined || other === undefined || one === other) return [];
      const [inA, inB] = [candidateAt(a, other), candidateAt(b, one)];
      return inA === undefined || inB === undefined ? [] : [{ places: [a, b], candidates: [inA, inB] }];
    }),
  );
}
/** What the week costs more if two dishes change places; the state stays as it is. */
export function addedBy(state: State, { places: [a, b], candidates: [inA, inB] }: Exchange): number {
  const [one, other] = [state.chosen[a]!, state.chosen[b]!];
  state.take(a);
  state.take(b);
  const both = (x: number, y: number): number => {
    const first = state.added(a, x);
    state.put(a, x);
    const sum = first + state.added(b, y);
    state.take(a);
    return sum;
  };
  const more = both(inA, inB) - both(one, other);
  state.put(a, one);
  state.put(b, other);
  return more;
}

/** The best weeks found, the best one first. None if a place has no dish that is possible here. */
export function search(state: State, options: SearchOptions): Week[] {
  const { random, start, locked = new Set(), remember = REMEMBERED } = options;
  const { places } = state.model;
  const { allowed } = state;
  const counts = allowed.map((list) => list.length);
  if (places.length === 0) return [{ score: state.score(), chosen: [] }];
  if (counts.includes(0)) return [];
  const end = state.evaluations() + options.evaluations;
  const free = places.flatMap((_, at) => (locked.has(at) ? [] : [at]));

  /** The dish that adds least to an empty place; what was there wins a tie. */
  const bestFor = (place: number, before: number): number => {
    let best = before;
    let least = before >= 0 ? state.added(place, before) : Infinity;
    for (const candidate of allowed[place]!) {
      if (candidate === before) continue;
      const added = state.added(place, candidate, least);
      if (added < least) {
        least = added;
        best = candidate;
      }
    }
    return best < 0 ? allowed[place]![0]! : best;
  };
  const isSpent = (place: number): boolean => state.evaluations() + counts[place]! > end;

  const exchangeOne = (): boolean => {
    for (const exchange of exchangesOf(state, free)) {
      if (state.evaluations() + 4 > end) return false;
      if (addedBy(state, exchange) > -EPSILON) continue;
      const { places: both, candidates } = exchange;
      for (const place of both) state.take(place);
      both.forEach((place, n) => state.put(place, candidates[n]!));
      return true;
    }
    return false;
  };
  const improve = (): void => {
    do replaceAll();
    while (exchangeOne());
  };
  const replaceAll = (): void => {
    let same = 0;
    for (let n = 0; same < free.length; n = (n + 1) % free.length) {
      const place = free[n]!;
      if (isSpent(place)) return;
      const before = state.chosen[place]!;
      state.take(place);
      const best = bestFor(place, before);
      state.put(place, best);
      same = best === before ? same + 1 : 0;
    }
  };

  const found = new Map<string, Week>();
  const note = (): number => {
    const score = state.score();
    const week = { score, chosen: [...state.chosen] };
    found.set(week.chosen.join(), week);
    if (found.size > 4 * remember) {
      const kept = [...found.values()].sort(byScore).slice(0, remember);
      found.clear();
      for (const one of kept) found.set(one.chosen.join(), one);
    }
    return score;
  };

  setTo(
    state,
    places.map((_, place) => {
      const from = start?.[place] ?? -1;
      return allowed[place]!.includes(from) ? from : -1;
    }),
  );
  const order = free
    .filter((place) => state.chosen[place]! < 0)
    .sort((a, b) => counts[a]! - counts[b]! || a - b);
  for (const place of order) state.put(place, bestFor(place, -1));
  improve();
  let now = { score: note(), chosen: [...state.chosen] };
  while (free.length > 0 && free.some((place) => !isSpent(place))) {
    const before = state.evaluations();
    const count = Math.min(free.length, SHAKE.least + Math.floor(random() * (SHAKE.most - SHAKE.least + 1)));
    const shaken = new Set<number>();
    while (shaken.size < count) shaken.add(free[Math.floor(random() * free.length)]!);
    for (const place of shaken) {
      state.take(place);
      state.put(place, allowed[place]![Math.floor(random() * counts[place]!)]!);
    }
    improve();
    const score = note();
    if (score <= now.score + random() * ACCEPT_WORSE) now = { score, chosen: [...state.chosen] };
    else setTo(state, now.chosen);
    // Every round has to cost something, or it would never end.
    if (state.evaluations() === before) break;
  }
  const weeks = [...found.values()].sort(byScore).slice(0, remember);
  setTo(state, weeks[0]!.chosen);
  return weeks;
}
