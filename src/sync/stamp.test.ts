import { describe, expect, it } from 'vitest';
import {
  AHEAD_MS,
  correctionFrom,
  createClock,
  isFollowOf,
  makeStamp,
  moveBack,
  newer,
  parseStamp,
  rankOf,
  STAMP,
  zeroStamp,
} from './stamp.ts';

describe('stamps', () => {
  it('are fixed-width text that sorts by rank, then time, then counter', () => {
    const a = makeStamp(1, 5, 'aaaaaaaa');
    expect(a).toBe('1-0000000000005-0000-aaaaaaaa');
    expect(STAMP.test(a)).toBe(true);
    expect(parseStamp(a)).toEqual({ rank: 1, ms: 5, counter: 0, device: 'aaaaaaaa' });
    expect(newer(makeStamp(2, 1, 'aaaaaaaa'), makeStamp(1, 9e12, 'aaaaaaaa'))).toBe(true);
    expect(newer(makeStamp(1, 10, 'aaaaaaaa'), makeStamp(1, 9, 'aaaaaaaa'))).toBe(true);
    expect(newer(makeStamp(1, 9, 'aaaaaaaa', 2), makeStamp(1, 9, 'ffffffff', 1))).toBe(true);
    expect(newer(a, a)).toBe(false);
  });

  it('count a missing stamp as the lowest', () => {
    expect(newer(zeroStamp('aaaaaaaa'), undefined)).toBe(true);
    expect(newer(undefined, zeroStamp('aaaaaaaa'))).toBe(false);
    expect(rankOf(undefined)).toBe(0);
    expect(parseStamp('3-0000000000000-0000-aaaaaaaa')).toBeNull();
  });
});

describe('clock', () => {
  it('never gives a time behind one it has seen, and follows the server', () => {
    let now = 1000;
    const clock = createClock('aaaaaaaa', () => now);
    expect(clock.tick()).toBe(1000);
    expect(clock.tick()).toBe(1001);
    clock.see({ a: makeStamp(1, 5000, 'bbbbbbbb') });
    expect(clock.tick()).toBe(5001);
    clock.correct(9000 - now);
    expect(clock.tick()).toBe(9000);
    now = 1500;
    expect(clock.tick()).toBe(9500);
  });

  it('forgets a time far ahead once the server has said what time it is', () => {
    const server = Date.parse('2027-01-05T10:00:00Z');
    let now = server + 3 * 86_400_000;
    const clock = createClock('aaaaaaaa', () => now);
    clock.tick();
    clock.correct(server - now);
    now += 3_600_000;
    expect(clock.tick()).toBe(server + 3_600_000);
  });
});

describe('the correction from a reply', () => {
  // The server read 100 while a request was on its way that took 30.
  const from = (held: number, took = 30) => correctionFrom(held, 100, 80, took);

  it('keeps one that the reply leaves possible', () => {
    for (const held of [20, 35, 50]) expect(from(held)).toBe(held);
  });

  it('else takes the nearer end', () => {
    expect(from(0)).toBe(20);
    expect(from(90)).toBe(50);
    expect(from(-90)).toBe(20);
  });

  it('is the difference of the clocks where the request took no time', () => {
    expect(from(0, 0)).toBe(20);
    expect(from(90, 0)).toBe(20);
  });
});

describe('unsent stamps that are too far ahead', () => {
  const server = Date.parse('2027-01-05T10:00:00Z');
  const days = 3 * 86_400_000;

  const time = (stamp: string) => parseStamp(stamp)!.ms;
  const limit = server + AHEAD_MS;

  it('end with the latest as far ahead as the server leaves alone, in the same order', () => {
    const rows: { id: string; stamps: Record<string, string> }[] = [
      {
        id: 'a',
        stamps: {
          name: makeStamp(1, server + days, 'aaaaaaaa'),
          weight: makeStamp(1, server - 5000, 'aaaaaaaa'),
        },
      },
      { id: 'b', stamps: { life: makeStamp(2, server + days - 60_000, 'aaaaaaaa', 7) } },
      // Left alone by the server, but written before the two far ones.
      { id: 'c', stamps: { life: makeStamp(1, limit, 'bbbbbbbb') } },
      { id: 'd', stamps: { life: makeStamp(1, server + 1000, 'bbbbbbbb') } },
    ];
    const moved = moveBack(rows, server);
    expect(moved[0]!.stamps).toEqual({
      name: makeStamp(1, limit, 'aaaaaaaa'),
      weight: rows[0]!.stamps.weight,
    });
    expect(moved[1]!.stamps.life).toBe(makeStamp(2, limit - 1, 'aaaaaaaa', 7));
    expect(moved[2]!.stamps.life).toBe(makeStamp(1, limit - 2, 'bbbbbbbb'));
    expect(moved[3]).toBe(rows[3]);
    expect(moveBack(moved, server + 1000)).toEqual(moved);
  });

  it('never put a change below what it changed, also after two clock errors', () => {
    // What the server took a moment ago, from a clock a little ahead.
    const taken = server - 30_000 + AHEAD_MS;
    const rows = [server + 3_600_000, server + days, server + 2 * days].map((ms) => ({
      stamps: { name: makeStamp(1, ms, 'aaaaaaaa') },
    }));
    const moved = moveBack(rows, server).map((row) => time(row.stamps.name));
    expect(moved).toEqual([limit - 2, limit - 1, limit]);
    for (const ms of moved) expect(ms).toBeGreaterThan(taken);
  });
});

describe('what counts as worked out from a value', () => {
  const at = (rank: 0 | 1, ms: number, counter: number) => makeStamp(rank, ms, 'aaaaaaaa', counter);
  const then = at(1, 5000, 3);

  it('has its rank and time and a higher counter, and nothing else', () => {
    expect(isFollowOf(at(1, 5000, 4), then)).toBe(true);
    for (const other of [then, at(1, 5000, 2), at(1, 5001, 4), at(1, 4999, 4), at(0, 5000, 4)])
      expect(isFollowOf(other, then), other).toBe(false);
    expect(isFollowOf(undefined, then)).toBe(false);
    expect(isFollowOf(then, undefined)).toBe(false);
  });
});
