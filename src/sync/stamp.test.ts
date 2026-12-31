import { describe, expect, it } from 'vitest';
import {
  AHEAD_MS,
  createClock,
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
    clock.correct(9000);
    expect(clock.tick()).toBe(9000);
    now = 1500;
    expect(clock.tick()).toBe(9500);
  });

  it('forgets a time far ahead once the server has said what time it is', () => {
    const server = Date.parse('2027-01-05T10:00:00Z');
    let now = server + 3 * 86_400_000;
    const clock = createClock('aaaaaaaa', () => now);
    clock.tick();
    clock.correct(server);
    now += 3_600_000;
    expect(clock.tick()).toBe(server + 3_600_000);
  });
});

describe('unsent stamps that are too far ahead', () => {
  const server = Date.parse('2027-01-05T10:00:00Z');
  const days = 3 * 86_400_000;

  it('are moved back together, the latest to the server’s time, and nothing else', () => {
    const rows: { id: string; stamps: Record<string, string> }[] = [
      {
        id: 'a',
        stamps: {
          name: makeStamp(1, server + days, 'aaaaaaaa'),
          weight: makeStamp(1, server - 5000, 'aaaaaaaa'),
        },
      },
      { id: 'b', stamps: { life: makeStamp(2, server + days - 60_000, 'aaaaaaaa', 7) } },
      // As far ahead as the server leaves alone: it stays, or a later edit would lose.
      { id: 'c', stamps: { life: makeStamp(1, server + AHEAD_MS, 'bbbbbbbb') } },
    ];
    const moved = moveBack(rows, server);
    expect(moved[0]!.stamps).toEqual({
      name: makeStamp(1, server, 'aaaaaaaa'),
      weight: rows[0]!.stamps.weight,
    });
    expect(moved[1]!.stamps.life).toBe(makeStamp(2, server - 60_000, 'aaaaaaaa', 7));
    expect(moved[2]).toBe(rows[2]);
    expect(moveBack(moved, server + 1000)).toEqual(moved);
  });
});
