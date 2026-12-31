import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLive, eventStream, type LiveEvents } from './live.ts';

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
afterEach(() => void vi.useRealTimers());

/** A live stream that keeps every stream it opens. */
function watched() {
  const streams: { events: LiveEvents; open: boolean }[] = [];
  let wanted = true;
  let changed = 0;
  const live = createLive(
    (events) => {
      const stream = { events, open: true };
      streams.push(stream);
      return () => void (stream.open = false);
    },
    () => wanted,
    () => changed++,
  );
  return {
    live,
    streams,
    last: () => streams.at(-1)!,
    changed: () => changed,
    want: (on: boolean) => {
      wanted = on;
      live.check();
    },
  };
}

/** How long it takes until another stream is opened. */
async function pauseOf(t: ReturnType<typeof watched>): Promise<number> {
  const before = t.streams.length;
  for (let waited = 1_000; ; waited += 1_000) {
    await vi.advanceTimersByTimeAsync(1_000);
    if (t.streams.length > before) return waited / 1_000;
    if (waited > 100_000) return Infinity;
  }
}

describe('the live stream of a phone', () => {
  it('is open only while it is wanted', () => {
    const t = watched();
    t.want(false);
    expect(t.streams).toHaveLength(0);
    t.want(true);
    t.want(true);
    expect(t.streams.map((s) => s.open)).toEqual([true]);
    t.want(false);
    expect(t.last().open).toBe(false);
    t.want(true);
    expect(t.streams.map((s) => s.open)).toEqual([false, true]);
  });

  it('asks for a sync once it opens, on a signal, and when an open one ends', () => {
    const t = watched();
    t.want(true);
    t.last().events.opened();
    t.last().events.changed();
    expect(t.changed()).toBe(2);
    t.last().events.ended();
    expect(t.changed()).toBe(3);
    // One that never opened says nothing about the session.
    t.live.retry();
    t.last().events.ended();
    expect(t.changed()).toBe(3);
  });

  it('is opened again after pauses that grow to a minute', async () => {
    const t = watched();
    t.want(true);
    const pauses = [];
    for (let i = 0; i < 7; i++) {
      t.last().events.ended();
      // Whatever else happens, the pause is waited out.
      t.live.check();
      pauses.push(await pauseOf(t));
    }
    expect(pauses).toEqual([2, 4, 8, 16, 32, 60, 60]);
  });

  it('pauses shortly again after one that lasted, not after one that ended at once', async () => {
    const t = watched();
    t.want(true);
    for (let i = 0; i < 3; i++) {
      t.last().events.ended();
      await pauseOf(t);
    }
    t.last().events.opened();
    t.last().events.ended();
    expect(await pauseOf(t)).toBe(16);
    t.last().events.opened();
    await vi.advanceTimersByTimeAsync(60_000);
    t.last().events.ended();
    expect(await pauseOf(t)).toBe(2);
  });

  it('does not wait out a pause once the app is seen again', () => {
    const t = watched();
    t.want(true);
    t.last().events.ended();
    t.live.retry();
    expect(t.streams.map((s) => s.open)).toEqual([true, true]);
  });

  it('does not hear a stream that it closed or gave up', async () => {
    const t = watched();
    t.want(true);
    const old = t.last();
    t.want(false);
    t.want(true);
    old.events.opened();
    old.events.changed();
    old.events.ended();
    expect(t.changed()).toBe(0);
    expect(await pauseOf(t)).toBe(Infinity);
    expect(t.last().open).toBe(true);
  });

  it('is no more once stopped, also in a pause', async () => {
    const t = watched();
    t.want(true);
    t.last().events.ended();
    t.live.stop();
    expect(await pauseOf(t)).toBe(Infinity);
  });
});

describe('the stream of the browser', () => {
  class Source {
    static made: Source[] = [];
    onopen: (() => void) | null = null;
    onmessage: (() => void) | null = null;
    onerror: (() => void) | null = null;
    closed = false;
    readonly url: string;
    constructor(url: string) {
      this.url = url;
      Source.made.push(this);
    }
    close() {
      this.closed = true;
    }
  }

  it('passes on what happens, and leaves the next try to the app', () => {
    const said: string[] = [];
    const close = eventStream(
      '/api/live',
      Source as unknown as typeof EventSource,
    )({
      opened: () => said.push('opened'),
      changed: () => said.push('changed'),
      ended: () => said.push('ended'),
    });
    const source = Source.made[0]!;
    expect(source.url).toBe('/api/live');
    source.onopen!();
    source.onmessage!();
    expect(source.closed).toBe(false);
    source.onerror!();
    // Closed, or the browser would try again by itself.
    expect([said, source.closed]).toEqual([['opened', 'changed', 'ended'], true]);
    close();
  });
});
