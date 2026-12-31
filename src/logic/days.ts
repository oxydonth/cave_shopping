// The solver compares dates thousands of times a second; parsing them into `Date` objects took most
// of its time.
import { addDays } from '../domain/dates.ts';
import type { DateStr } from '../domain/types.ts';

const digits = (date: DateStr, from: number, to: number): number => {
  let value = 0;
  for (let at = from; at < to; at++) value = value * 10 + date.charCodeAt(at) - 48;
  return value;
};

/** Days since a fixed day long ago, in the Gregorian calendar; the year is taken to begin in March. */
function dayNumber(date: DateStr): number {
  const month = digits(date, 5, 7);
  const year = digits(date, 0, 4) - (month <= 2 ? 1 : 0);
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + digits(date, 8, 10);
  return 365 * year + Math.floor(year / 4) - Math.floor(year / 100) + Math.floor(year / 400) + dayOfYear;
}

/** Like `diffDays` of src/domain/dates.ts: positive when `b` is later. */
export const daysBetween = (a: DateStr, b: DateStr): number => (a === b ? 0 : dayNumber(b) - dayNumber(a));

/** The days of a week from its first one. */
export const weekDates = (weekStart: DateStr): DateStr[] =>
  Array.from({ length: 7 }, (_, n) => addDays(weekStart, n));
