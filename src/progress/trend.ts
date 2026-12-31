// The weight trend and its slope (WP-13, section 3). Pure: the caller passes today.
import { addDays } from '../domain/dates.ts';
import type { DateStr, WeightEntry } from '../domain/types.ts';

export const TREND = {
  minKg: 20,
  maxKg: 400,
  decayDays: 21, // weight of an entry: exp(-age / decayDays)
  minEntries: 7,
  minSpanDays: 14,
  gapDays: 14, // more than this without entries breaks the line
  pairDays: 7, // slopes only between entries at least this far apart
  madScale: 1.4826,
  minSpreadPct: 0.4, // of body weight
  errorInflation: 1.47, // neighbouring days are alike
  z: 1.96,
  levelDays: 28,
  levelEntries: 4,
} as const;

/** One entry as a day number. */
export interface Point {
  day: number;
  kg: number;
}

// Days since 1970 of a YYYY-MM-DD string. As diffDays, but without splitting:
// every evaluation reads every entry.
export const dayNumber = (date: DateStr): number =>
  Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000;
export const dateOfDay = (day: number): DateStr => addDays('1970-01-01', day);

/**
 * Sorted, one per day (the later one wins). Impossible values and dates are left
 * out, so a bad row can only make the data thinner, never change a number.
 */
export function points(entries: readonly WeightEntry[]): Point[] {
  const byDay = new Map<number, number>();
  for (const e of entries) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) continue;
    const day = dayNumber(e.date);
    // A day that does not exist, such as 29 February 2031, would otherwise move to the next month.
    if (!Number.isInteger(day) || dateOfDay(day) !== e.date) continue;
    if (typeof e.kg === 'number' && e.kg >= TREND.minKg && e.kg <= TREND.maxKg) byDay.set(day, e.kg);
    else byDay.delete(day);
  }
  return [...byDay].map(([day, kg]) => ({ day, kg })).sort((a, b) => a.day - b.day);
}

/** Straight line through `list`, newer entries weighted more, read at the day of its last entry or `at`. */
function fitAt(list: readonly Point[], at: number): number {
  let s = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of list) {
    const x = p.day - at;
    const w = Math.exp(x / TREND.decayDays);
    s += w;
    sx += w * x;
    sy += w * p.kg;
    sxx += w * x * x;
    sxy += w * x * p.kg;
  }
  const det = s * sxx - sx * sx;
  const slope = det > 1e-9 ? (s * sxy - sx * sy) / det : 0;
  return (sy - slope * sx) / s;
}

const longEnough = (list: readonly Point[]) =>
  list.length >= TREND.minEntries && list.at(-1)!.day - list[0]!.day >= TREND.minSpanDays;

/** Index of the first entry of the unbroken run that ends at `end`. */
function runStart(list: readonly Point[], end: number): number {
  let start = end;
  while (start > 0 && list[start]!.day - list[start - 1]!.day <= TREND.gapDays) start--;
  return start;
}

/** The trend at entry `end`, fitted to the unbroken run so far; null while it is too short. */
export function trendAt(list: readonly Point[], end: number): number | null {
  if (end < 0) return null;
  const run = list.slice(runStart(list, end), end + 1);
  return longEnough(run) ? fitAt(run, list[end]!.day) : null;
}

/** The trend at entry `end`, running across gaps (for the check of an unplanned loss). */
export function trendAcrossGaps(list: readonly Point[], end: number): number | null {
  if (end < 0) return null;
  const all = list.slice(0, end + 1);
  return longEnough(all) ? fitAt(all, list[end]!.day) : null;
}

/**
 * One point for every entry day that has a trend. Past values never change.
 * Join two points only if they are at most TREND.gapDays apart.
 */
export function trendLine(entries: readonly WeightEntry[]): { date: DateStr; kg: number }[] {
  const list = points(entries);
  return list.flatMap((p, i) => {
    const kg = trendAt(list, i);
    return kg === null ? [] : [{ date: dateOfDay(p.day), kg }];
  });
}

export function median(values: ArrayLike<number>): number {
  const sorted = Float64Array.from(values).sort();
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
}

export interface Slope {
  pct: number; // % of body weight per week
  lowPct: number;
  highPct: number;
  level: number; // kg on the line at `today`
  kgPerDay: number;
}

/** Theil-Sen slope of the given points; null if no two are far enough apart. */
export function fitSlope(list: readonly Point[], today: number): Slope | null {
  const slopes: number[] = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const apart = list[j]!.day - list[i]!.day;
      if (apart >= TREND.pairDays) slopes.push((list[j]!.kg - list[i]!.kg) / apart);
    }
  }
  if (!slopes.length) return null;
  const kgPerDay = median(slopes);
  const offset = median(list.map((p) => p.kg - kgPerDay * (p.day - today)));
  const residual = median(list.map((p) => Math.abs(p.kg - offset - kgPerDay * (p.day - today))));
  const spread = Math.max(TREND.madScale * residual, (TREND.minSpreadPct / 100) * offset);
  const meanDay = list.reduce((sum, p) => sum + p.day, 0) / list.length;
  const squares = list.reduce((sum, p) => sum + (p.day - meanDay) ** 2, 0);
  const error = (TREND.errorInflation * spread) / Math.sqrt(squares);
  const toPct = 700 / offset;
  return {
    pct: kgPerDay * toPct,
    lowPct: (kgPerDay - TREND.z * error) * toPct,
    highPct: (kgPerDay + TREND.z * error) * toPct,
    level: offset,
    kgPerDay,
  };
}

/** Slope and range over the last `days` days up to and including `today`. */
export function slope(entries: readonly WeightEntry[], today: DateStr, days: number): Slope | null {
  const end = dayNumber(today);
  return fitSlope(
    points(entries).filter((p) => p.day <= end && p.day > end - days),
    end,
  );
}

/**
 * The level at entry `end` that one mistyped entry cannot move: Theil-Sen over
 * the 28 days up to it, over the last 7 entries if those days hold under 4.
 */
export function robustLevel(list: readonly Point[], end: number): number | null {
  if (end < 0) return null;
  const last = list[end]!.day;
  let w = list.slice(0, end + 1).filter((p) => p.day > last - TREND.levelDays);
  if (w.length < TREND.levelEntries) w = list.slice(Math.max(0, end - 6), end + 1);
  return fitSlope(w, last)?.level ?? median(w.map((p) => p.kg));
}
