// The running comparison. It lives outside the screens: leaving the page does not stop it.
import { useSyncExternalStore } from 'react';
import type { OptimiseInput, OptimiseResult, WeekInput } from '../../domain/types.ts';
import { startOptimise, type Running } from '../../optimiser/client.ts';

export type Search =
  | { state: 'idle' }
  | { state: 'running'; run: number; week: WeekInput; shops: number; progress: number }
  | { state: 'done'; run: number; week: WeekInput; input: OptimiseInput; result: OptimiseResult }
  | { state: 'failed'; run: number; week: WeekInput };

let search: Search = { state: 'idle' };
let running: Running | null = null;
let runs = 0;
const listeners = new Set<() => void>();

function set(next: Search): void {
  search = next;
  for (const listener of listeners) listener();
}

/** In the app in a worker of its own; Node, where the component tests run, has none. */
function start(input: OptimiseInput, onProgress: (done: number) => void): Running {
  if (typeof Worker !== 'undefined') return startOptimise(input, onProgress);
  const stop = new AbortController();
  const result = import('../../optimiser/index.ts').then(({ optimise }) =>
    optimise(input, onProgress, stop.signal),
  );
  return { result, cancel: () => stop.abort() };
}

export function startSearch(week: WeekInput, input: OptimiseInput): void {
  running?.cancel();
  const run = ++runs;
  set({ state: 'running', run, week, shops: input.chains.length, progress: 0 });
  const mine = start(input, (progress) => {
    if (search.state === 'running' && search.run === run) set({ ...search, progress });
  });
  running = mine;
  mine.result.then(
    (result) => {
      if (run === runs) set({ state: 'done', run, week, input, result });
    },
    (error: unknown) => {
      if (run !== runs) return;
      console.error(error);
      set({ state: 'failed', run, week });
    },
  );
}

/** Stops a running comparison and forgets the last one. */
export function clearSearch(): void {
  running?.cancel();
  running = null;
  runs += 1;
  set({ state: 'idle' });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useSearch = (): Search => useSyncExternalStore(subscribe, () => search);
