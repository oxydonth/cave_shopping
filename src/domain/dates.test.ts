import { describe, expect, it } from 'vitest';
import { addDays, diffDays, weekStartOf, weekday } from './dates.ts';

describe('dates', () => {
  it.each([
    ['2026-01-31', 1, '2026-02-01'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2027-01-01', -1, '2026-12-31'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2027-02-28', 1, '2027-03-01'],
    ['2027-03-27', 1, '2027-03-28'], // clocks go forward
    ['2027-03-28', 1, '2027-03-29'],
    ['2027-10-30', 1, '2027-10-31'], // clocks go back
    ['2027-10-31', 1, '2027-11-01'],
  ])('%s %i days', (from, n, to) => {
    expect(addDays(from, n)).toBe(to);
    expect(diffDays(from, to)).toBe(n);
  });

  it('counts across both clock changes', () => {
    expect(diffDays('2027-03-01', '2027-04-01')).toBe(31);
    expect(diffDays('2027-11-01', '2027-10-01')).toBe(-31);
  });

  it('numbers weekdays from Monday', () => {
    expect(weekday('2027-01-04')).toBe(1);
    expect(weekday('2027-01-03')).toBe(7);
  });

  it('starts a Saturday shopping week on Sunday', () => {
    expect(weekStartOf('2027-01-03', 6)).toBe('2027-01-03'); // Sunday
    expect(weekStartOf('2027-01-09', 6)).toBe('2027-01-03'); // the Saturday after
    expect(weekStartOf('2027-01-10', 6)).toBe('2027-01-10');
  });

  it.each([1, 2, 3, 4, 5, 6, 7] as const)('shopping weekday %i', (shopping) => {
    for (let n = 0; n < 21; n++) {
      const d = addDays('2026-12-20', n);
      const start = weekStartOf(d, shopping);
      expect(weekday(addDays(start, -1))).toBe(shopping);
      expect(diffDays(start, d)).toBeGreaterThanOrEqual(0);
      expect(diffDays(start, d)).toBeLessThan(7);
    }
  });
});
