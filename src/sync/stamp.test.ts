import { describe, expect, it } from 'vitest';
import { createClock, makeStamp, newer, parseStamp, rankOf, STAMP, zeroStamp } from './stamp.ts';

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
});
