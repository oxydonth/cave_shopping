import { expect, it } from 'vitest';
import { addDays, diffDays } from '../domain/dates.ts';
import { daysBetween, weekDates } from './days.ts';

it('counts days like the shared function', () => {
  const start = '2023-12-25';
  for (let n = 0; n < 1500; n++) {
    const date = addDays(start, n);
    expect(daysBetween(start, date)).toBe(n);
    expect(daysBetween(date, '2027-01-10')).toBe(diffDays(date, '2027-01-10'));
  }
});

it('lists a week over new year', () => {
  expect(weekDates('2027-12-28')[4]).toBe('2028-01-01');
  expect(weekDates('2027-12-28')).toHaveLength(7);
});
