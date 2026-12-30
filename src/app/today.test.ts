import { expect, it } from 'vitest';
import { todayBerlin } from './today.ts';

it.each([
  ['just before midnight in summer', Date.UTC(2027, 6, 14, 21, 59), '2027-07-14'],
  ['just after midnight in summer', Date.UTC(2027, 6, 14, 22, 1), '2027-07-15'],
  ['just before midnight in winter', Date.UTC(2027, 0, 14, 22, 59), '2027-01-14'],
  ['just after midnight in winter', Date.UTC(2027, 0, 14, 23, 1), '2027-01-15'],
  ['the new year', Date.UTC(2026, 11, 31, 23, 30), '2027-01-01'],
])('is the Berlin day %s', (_name, instant, day) => {
  expect(todayBerlin(new Date(instant))).toBe(day);
});
