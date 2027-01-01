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

  const improve = (): void => {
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
