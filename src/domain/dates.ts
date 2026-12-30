// Calendar arithmetic on YYYY-MM-DD strings. A date is a day, not an instant, so
// everything is calculated in UTC, where every day has 24 hours.
import type { DateStr } from './types.ts';

type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const DAY = 86_400_000;

function toUtc(d: DateStr): number {
  const [year, month, day] = d.split('-').map(Number);
  return Date.UTC(year!, month! - 1, day);
}

const two = (n: number) => String(n).padStart(2, '0');

export function addDays(d: DateStr, n: number): DateStr {
  const date = new Date(toUtc(d) + n * DAY);
  return `${date.getUTCFullYear()}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}`;
}

/** Days from `a` to `b`: positive when `b` is later, so addDays(a, diffDays(a, b)) is `b`. */
export function diffDays(a: DateStr, b: DateStr): number {
  return (toUtc(b) - toUtc(a)) / DAY;
}

/** Monday is 1, Sunday is 7. */
export function weekday(d: DateStr): Weekday {
  return (((new Date(toUtc(d)).getUTCDay() + 6) % 7) + 1) as Weekday;
}

/** The latest day after a shopping weekday that is not after `d`. */
export function weekStartOf(d: DateStr, shoppingWeekday: Weekday): DateStr {
  const first = (shoppingWeekday % 7) + 1;
  return addDays(d, -((weekday(d) - first + 7) % 7));
}
