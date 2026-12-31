// The page's side of the planner: one worker, one build at a time. `AppPort.build` of
// the real port is `planWeek`.
import type { WeekInput } from '../../domain/types.ts';
import type { BuildResult } from '../contract.ts';
import type { PlanReply } from './worker.ts';

/** Kept for the next build: starting it takes time on a phone. */
let worker: Worker | null = null;
/** Ends the build in progress, if there is one. */
let stop: ((reason: unknown) => void) | null = null;

function started(): Worker {
  if (worker) return worker;
  const fresh = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  // One that does not load must not stay: it would never answer.
  fresh.onerror = () => {
    if (worker === fresh) worker = null;
  };
  return (worker = fresh);
}

/** Starts the worker ahead of the first build. */
export function preparePlanner(): void {
  if (typeof Worker !== 'undefined') started();
}

/** `buildWeek` in the worker. A newer build or `signal` ends it; it then rejects. */
export function planWeek(input: WeekInput, signal: AbortSignal): Promise<BuildResult> {
  stop?.(new DOMException('A newer build', 'AbortError'));
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const running = started();
    const done = () => {
      stop = null;
      signal.removeEventListener('abort', cancel);
      running.onmessage = running.onmessageerror = null;
    };
    // Planning cannot be interrupted: the worker goes with it.
    const fail = (reason: unknown) => {
      done();
      running.terminate();
      if (worker === running) worker = null;
      reject(reason);
    };
    const cancel = () => fail(signal.reason);
    stop = fail;
    signal.addEventListener('abort', cancel);
    running.onmessage = ({ data }: MessageEvent<PlanReply>) => {
      done();
      if ('error' in data) reject(new Error(data.error));
      else resolve(data.result);
    };
    running.onerror = (event) => {
      event.preventDefault();
      fail(new Error('The planner stopped'));
    };
    running.onmessageerror = () => fail(new Error('The planner sent nothing readable'));
    try {
      running.postMessage(input);
    } catch (error) {
      fail(error);
    }
  });
}
