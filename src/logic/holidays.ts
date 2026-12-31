// On which days shops are open, and which day the household shops. Source of the holidays: DGB,
// see docs/plans/WP-4.md, section 5. Holidays of single municipalities are left out.
import { addDays, weekStartOf, weekday } from '../domain/dates.ts';
import type { DateStr, Settings } from '../domain/types.ts';

export { weekStartOf };

const SUNDAY = 7;

/** Nationwide, `MM-DD`. */
const FIXED = new Set(['01-01', '05-01', '10-03', '12-25', '12-26']);
/** Nationwide, days after Easter Sunday: Good Friday, Easter Monday, Ascension, Whit Monday. */
const AFTER_EASTER = [-2, 1, 39, 50];

const CORPUS_CHRISTI_AFTER_EASTER = 60;
const CORPUS_CHRISTI = ['BW', 'BY', 'HE', 'NW', 'RP', 'SL'];
const REGIONAL: Readonly<Record<string, readonly string[]>> = {
  '01-06': ['BW', 'BY', 'ST'],
  '03-08': ['BE', 'MV'],
  '08-15': ['BY', 'SL'], // in Bavaria not everywhere, but in most places
  '09-20': ['TH'],
  '10-31': ['BB', 'HB', 'HH', 'MV', 'NI', 'SN', 'ST', 'SH', 'TH'],
  '11-01': ['BW', 'BY', 'NW', 'RP', 'SL'],
};
const REPENTANCE_DAY = ['SN'];

/** Easter Sunday in the Gregorian calendar (Meeus, Jones, Butcher). */
export function easterSunday(year: number): DateStr {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  const two = (value: number) => String(value).padStart(2, '0');
  return `${year}-${two(Math.floor(n / 31))}-${two((n % 31) + 1)}`;
}

/** The codes of the federal states. */
export const REGIONS: readonly string[] = 'BW BY BE BB HB HH HE MV NI NW RP SL SN ST SH TH'.split(' ');

function isHoliday(date: DateStr, region: string | null): boolean {
  const monthDay = date.slice(5);
  if (FIXED.has(monthDay)) return true;
  const easter = easterSunday(Number(date.slice(0, 4)));
  if (AFTER_EASTER.some((days) => addDays(easter, days) === date)) return true;
  if (region === null) return false;
  if (REGIONAL[monthDay]?.includes(region)) return true;
  if (CORPUS_CHRISTI.includes(region) && addDays(easter, CORPUS_CHRISTI_AFTER_EASTER) === date) return true;
  // The Wednesday before 23 November.
  return REPENTANCE_DAY.includes(region) && weekday(date) === 3 && monthDay >= '11-16' && monthDay <= '11-22';
}

/**
 * `region` is one of `REGIONS`, or null for the nationwide holidays only. Any other text is an error:
 * the household would stand before a closed shop without knowing why.
 */
export function shopOpen(date: DateStr, region: string | null): boolean {
  if (region !== null && !REGIONS.includes(region)) throw new RangeError('unknown holiday region');
  return weekday(date) !== SUNDAY && !isHoliday(date, region);
}

/**
 * The day before the week starts, or the last open day before it. Never later, or the first meals
 * would lack food; the week itself does not move.
 */
export function shoppingDayFor(
  weekStart: DateStr,
  shoppingWeekday: Settings['shoppingWeekday'],
  region: string | null,
): DateStr {
  let date = addDays(weekStartOf(weekStart, shoppingWeekday), -1);
  while (!shopOpen(date, region)) date = addDays(date, -1);
  return date;
}
