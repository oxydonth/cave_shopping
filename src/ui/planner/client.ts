// The page's side of the planner: one worker, one build at a time. `AppPort.build` of
// the real port is `planWeek`.
import type { WeekInput } from '../../domain/types.ts';
import type { BuildResult } from '../contract.ts';
import type { EatOutAnswer, EatOutArgs, PlanReply } from './worker.ts';

/** Kept for the next build: starting it takes time on a phone. */
let worker: Worker | null = null;
/** Ends the build in progress, if there is one. */
let stop: ((reason: unknown) => void) | null = null;

/** A second worker for meals out, so that a build never ends one, nor the other way round. */
let eater: Worker | null = null;

const newWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

function started(): Worker {
  if (worker) return worker;
  const fresh = newWorker();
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
      if ('result' in data) resolve(data.result);
      else reject(new Error('error' in data ? data.error : 'The planner sent something else'));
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

/** A meal out is worked out in far less; a worker that says nothing this long never will. */
const PATIENCE_MS = 20_000;

function newEater(): Worker {
  const fresh = newWorker();
  // Also while nobody waits for an answer: one that did not load would never give one.
  fresh.onerror = (event) => {
    event.preventDefault();
    fresh.terminate();
    if (eater === fresh) eater = null;
  };
  return fresh;
}

/** Starts the worker of `planEatOut` ahead of the first meal out. */
export function prepareEatOut(): void {
  if (typeof Worker !== 'undefined') eater ??= newEater();
}

/** `eatOut` in a worker. One call at a time, as the worker has one `onmessage`. */
export function planEatOut(args: EatOutArgs): Promise<EatOutAnswer> {
  return new Promise((resolve, reject) => {
    const running = (eater ??= newEater());
    const idle = running.onerror;
    const done = () => {
      clearTimeout(patience);
      running.onerror = idle;
      running.onmessage = running.onmessageerror = null;
    };
    const fail = (reason: Error) => {
      done();
      running.terminate();
      if (eater === running) eater = null;
      reject(reason);
    };
    const patience = setTimeout(() => fail(new Error('The planner did not answer')), PATIENCE_MS);
    running.onmessage = ({ data }: MessageEvent<PlanReply>) => {
      if (!('options' in data))
        return fail(new Error('error' in data ? data.error : 'The planner sent something else'));
      done();
      resolve(data);
    };
    running.onerror = (event) => {
      event.preventDefault();
      fail(new Error('The planner stopped'));
    };
    running.onmessageerror = () => fail(new Error('The planner sent nothing readable'));
    try {
      running.postMessage({ eatOut: args });
    } catch (error) {
      fail(error as Error);
    }
  });
}
