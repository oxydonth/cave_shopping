// When a chain is read, and what a page that was read says about which days. Pure.
import { addDays, diffDays, weekday } from '../../src/domain/dates.ts';
import type { DateStr, OfferCoverage, OfferSource } from '../../src/domain/types.ts';
import { calendarWeek, overlaps, type ReadResult } from './offer.ts';

export interface DueState {
  enabled: boolean;
  state: OfferSource['state'];
  lastTry: DateStr | null; // the day in Europe/Berlin
  failures: number; // tries in a row that stored nothing
}

const DAYS = [7, 1, 3, 5]; // Sunday, Monday, Wednesday, Friday

export function isDue({ enabled, state, lastTry, failures }: DueState, today: DateStr): boolean {
  if (!enabled || state === 'refused') return false;
  if (lastTry === null) return true;
  if (lastTry >= today) return false; // never twice a day
  // after a failure the next days are tried too, three in all
  return DAYS.includes(weekday(today)) || (failures >= 1 && failures <= 3);
}

export const robotsDue = (robotsAt: DateStr | null, today: DateStr): boolean =>
  robotsAt === null || diffDays(robotsAt, today) >= 7;

export interface CheckedPage extends ReadResult {
  chain: string;
  week: 'current' | 'next';
  checkedAt: string;
}

// The largest shares of offers in a complete week. On the saved pages 14 to 22 % had
// no price per kg or litre to check against, 3 to 5 % no pack and none an assumed end.
const MOST = { unchecked: 0.35, noPack: 0.1, assumed: 0.05 };

// Anything missing or not understood: what is not listed may still be on offer.
function isWhole(page: CheckedPage): boolean {
  const { offers } = page;
  const assumed = offers.filter((o) => o.validToAssumed).length;
  return (
    page.unreadDeals === 0 &&
    page.badItems === 0 &&
    page.noPrice === 0 &&
    page.emptyFood === 0 &&
    offers.length - page.baseChecked <= MOST.unchecked * offers.length &&
    page.noPack <= MOST.noPack * offers.length &&
    assumed <= MOST.assumed * offers.length
  );
}

/**
 * The days that a page which passed its checks speaks for, from today on. Kaufland's
 * page also shows a part of next week, which is never complete.
 */
export function coverage(page: CheckedPage, thin: boolean, today: DateStr): OfferCoverage[] {
  const { monday, sunday } = calendarWeek(today);
  const { chain, checkedAt } = page;
  const days = (first: DateStr, last: DateStr, status: OfferCoverage['status']) => {
    const rows: OfferCoverage[] = [];
    for (let day = first; day <= last; day = addDays(day, 1))
      rows.push({ chain, validOn: day, status, checkedAt });
    return rows;
  };
  const full =
    !thin &&
    isWhole(page) &&
    // Penny's page is read without a store, so it may lack what a store offers
    chain !== 'penny' &&
    (chain !== 'kaufland' || (page.branchMatched !== null && page.branchMatched >= 0.95));
  const status = full ? 'complete' : 'partial';
  const nextMonday = addDays(monday, 7);
  const nextSunday = addDays(sunday, 7);

  if (page.week === 'next') return days(nextMonday, nextSunday, status);
  const rows = days(today, sunday, status);
  // these two show a part of next week on the same page
  const more =
    (chain === 'kaufland' || chain === 'penny') &&
    page.offers.some((o) => overlaps(o.validFrom, o.validTo, nextMonday, nextSunday));
  return more ? [...rows, ...days(nextMonday, nextSunday, 'partial')] : rows;
}

/** Mondays of the weeks in which a missing offer may be withdrawn. */
export function withdrawIn(rows: OfferCoverage[]): DateStr[] {
  const complete = rows.filter((r) => r.status === 'complete').map((r) => calendarWeek(r.validOn).monday);
  return [...new Set(complete)].sort();
}
