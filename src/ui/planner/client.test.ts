import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WeekInput } from '../../domain/types.ts';

/** Stands for the thread: the test answers for it. */
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { preventDefault(): void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  sent: unknown[] = [];
  ended = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(message: unknown) {
    this.sent.push(message);
  }
  terminate() {
    this.ended = true;
  }
}

const input = (seed: number) => ({ seed }) as WeekInput;
const reply = (plan: string) => ({ data: { result: { plan } } });
const running = () => FakeWorker.all.filter((w) => !w.ended);
const never = new AbortController().signal;
const load = async () => await import('./client.ts');

beforeEach(() => {
  FakeWorker.all = [];
  vi.resetModules();
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => void vi.unstubAllGlobals());

describe('the planner', () => {
  it('keeps one worker for one build after the other', async () => {
    const { planWeek, preparePlanner } = await load();
    preparePlanner();
    for (const seed of [1, 2]) {
      const built = planWeek(input(seed), never);
      FakeWorker.all[0]!.onmessage!(reply(`week ${seed}`));
      await expect(built).resolves.toEqual({ plan: `week ${seed}` });
    }
    expect(FakeWorker.all).toHaveLength(1);
    expect(FakeWorker.all[0]!.sent).toEqual([input(1), input(2)]);
  });

  it('never runs a second build beside the first', async () => {
    const { planWeek } = await load();
    const first = planWeek(input(1), never);
    const second = planWeek(input(2), never);
    await expect(first).rejects.toThrow('A newer build');
    expect(running()).toHaveLength(1);
    running()[0]!.onmessage!(reply('newest'));
    await expect(second).resolves.toEqual({ plan: 'newest' });
  });

  it('ends the worker when the build is cancelled, and starts another for the next', async () => {
    const { planWeek } = await load();
    const controller = new AbortController();
    const built = planWeek(input(1), controller.signal);
    controller.abort();
    await expect(built).rejects.toThrow();
    expect(running()).toHaveLength(0);
    await expect(planWeek(input(2), controller.signal)).rejects.toThrow();
    void planWeek(input(3), never);
    expect(running()).toHaveLength(1);
  });

  it('says that it failed: a thrown error, or a worker that stops', async () => {
    const { planWeek } = await load();
    const thrown = planWeek(input(1), never);
    running()[0]!.onmessage!({ data: { error: 'Error: no dishes' } });
    await expect(thrown).rejects.toThrow('no dishes');
    const stopped = planWeek(input(2), never);
    running()[0]!.onerror!({ preventDefault: () => {} });
    await expect(stopped).rejects.toThrow('stopped');
    expect(running()).toHaveLength(0);
  });

  it('drops a worker that did not load before the first build', async () => {
    const { planWeek, preparePlanner } = await load();
    preparePlanner();
    FakeWorker.all[0]!.onerror!({ preventDefault: () => {} });
    void planWeek(input(1), never);
    expect(FakeWorker.all).toHaveLength(2);
    expect(FakeWorker.all[1]!.sent).toHaveLength(1);
  });

  it('asks for a meal out in a second worker, which a build leaves alone', async () => {
    const { planEatOut, planWeek, prepareEatOut } = await load();
    prepareEatOut();
    const args = ['plan', ['person']] as unknown as Parameters<typeof planEatOut>[0];
    const asked = planEatOut(args);
    void planWeek(input(1), never);
    expect(running()).toHaveLength(2);
    expect(FakeWorker.all[0]!.sent).toEqual([{ eatOut: args }]);
    FakeWorker.all[0]!.onmessage!({ data: { options: [] } });
    await expect(asked).resolves.toEqual({ options: [] });
  });

  it('says that a meal out failed, and starts another worker for the next', async () => {
    const { planEatOut } = await load();
    const args = [] as unknown as Parameters<typeof planEatOut>[0];
    const thrown = planEatOut(args);
    FakeWorker.all[0]!.onmessage!({ data: { error: 'Error: no week' } });
    await expect(thrown).rejects.toThrow('no week');
    const stopped = planEatOut(args);
    FakeWorker.all[1]!.onerror!({ preventDefault: () => {} });
    await expect(stopped).rejects.toThrow('stopped');
    expect(running()).toHaveLength(0);
  });

  it('drops a meal-out worker that did not load while nobody was asking', async () => {
    const { planEatOut, prepareEatOut } = await load();
    prepareEatOut();
    FakeWorker.all[0]!.onerror!({ preventDefault: () => {} });
    const asked = planEatOut([] as unknown as Parameters<typeof planEatOut>[0]);
    expect(FakeWorker.all).toHaveLength(2);
    FakeWorker.all[1]!.onmessage!({ data: { options: [] } });
    await expect(asked).resolves.toEqual({ options: [] });
  });

  it('gives up on a meal-out worker that says nothing, and starts another', async () => {
    vi.useFakeTimers();
    const { planEatOut } = await load();
    const args = [] as unknown as Parameters<typeof planEatOut>[0];
    const silent = expect(planEatOut(args)).rejects.toThrow('did not answer');
    await vi.advanceTimersByTimeAsync(20_000);
    await silent;
    expect(running()).toHaveLength(0);
    void planEatOut(args);
    expect(running()).toHaveLength(1);
    vi.useRealTimers();
  });
});
