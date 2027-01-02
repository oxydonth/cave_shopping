// The page's side of the comparison: a worker of its own for each run. It cannot be interrupted while it
// calculates, so cancelling ends it.
import type { OptimiseInput, OptimiseResult } from '../domain/types.ts';
import type { OptimiseReply } from './worker.ts';

export interface Running {
  result: Promise<OptimiseResult>;
  /** `result` then rejects with an `AbortError`. */
  cancel(): void;
}

/** `onProgress` gets the part that is done, from 0 to 1. */
export function startOptimise(input: OptimiseInput, onProgress?: (done: number) => void): Running {
  let cancel = (): void => {};
  const result = new Promise<OptimiseResult>((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    let isOver = false;
    const end = (answer: () => void): void => {
      if (isOver) return;
      isOver = true;
      worker.terminate();
      answer();
    };
    const fail = (reason: unknown): void => end(() => reject(reason));
    cancel = () => fail(new DOMException('The comparison was cancelled', 'AbortError'));
    worker.onmessage = ({ data }: MessageEvent<OptimiseReply>) => {
      if (isOver) return;
      if ('progress' in data) onProgress?.(data.progress);
      else if ('result' in data) end(() => resolve(data.result));
      else fail(new Error(data.error));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      fail(new Error('The comparison stopped'));
    };
    worker.onmessageerror = () => fail(new Error('The comparison sent nothing readable'));
    try {
      worker.postMessage(input);
    } catch (error) {
      fail(error);
    }
  });
  return { result, cancel: () => cancel() };
}
