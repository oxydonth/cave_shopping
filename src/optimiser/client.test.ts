import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OptimiseInput, OptimiseResult } from '../domain/types.ts';
import { startOptimise } from './client.ts';
import type { OptimiseReply } from './worker.ts';

/** Stands for the thread: the test answers for it. */
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((event: { data: OptimiseReply }) => void) | null = null;
  onerror: ((event: { preventDefault(): void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  sent: unknown[] = [];
  ended = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(message: unknown) {
    if (message === 'unreadable') throw new Error('DataCloneError');
    this.sent.push(message);
  }
  terminate() {
    this.ended = true;
  }
}
const input = { seed: 1 } as OptimiseInput;
const answer = { finished: true } as OptimiseResult;
const last = () => FakeWorker.all.at(-1)!;

beforeEach(() => {
  FakeWorker.all = [];
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => void vi.unstubAllGlobals());

describe('the comparison beside the page', () => {
  it('tells how far it is, then the answer, and ends its worker', async () => {
    const seen: number[] = [];
    const { result } = startOptimise(input, (done) => seen.push(done));
    last().onmessage!({ data: { progress: 0.2 } });
    last().onmessage!({ data: { progress: 0.7 } });
    last().onmessage!({ data: { result: answer } });
    last().onmessage!({ data: { progress: 0.9 } });
    await expect(result).resolves.toBe(answer);
    expect(seen).toEqual([0.2, 0.7]);
    expect(last().sent).toEqual([input]);
    expect(last().ended).toBe(true);
  });

  it('ends at once when it is cancelled, and the next run has a new worker', async () => {
    const first = startOptimise(input);
    first.cancel();
    first.cancel();
    await expect(first.result).rejects.toMatchObject({ name: 'AbortError' });
    expect(last().ended).toBe(true);
    const second = startOptimise(input);
    expect(FakeWorker.all).toHaveLength(2);
    last().onmessage!({ data: { result: answer } });
    await expect(second.result).resolves.toBe(answer);
    second.cancel();
    await expect(second.result).resolves.toBe(answer);
  });

  it('says that it failed', async () => {
    const thrown = startOptimise(input);
    last().onmessage!({ data: { error: 'Error: no dishes' } });
    await expect(thrown.result).rejects.toThrow('no dishes');
    const stopped = startOptimise(input);
    last().onerror!({ preventDefault: () => {} });
    await expect(stopped.result).rejects.toThrow('stopped');
    const unsent = startOptimise('unreadable' as unknown as OptimiseInput);
    await expect(unsent.result).rejects.toThrow('DataCloneError');
    expect(FakeWorker.all.every((worker) => worker.ended)).toBe(true);
  });
});
