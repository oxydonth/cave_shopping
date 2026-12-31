// Whether a page that was read may replace what is stored. Pure.
import type { DateStr } from '../../src/domain/types.ts';
import { addDays } from '../../src/domain/dates.ts';
import { calendarWeek, overlaps, type ReadResult, type Reason } from './offer.ts';

export interface History {
  foodCounts: number[]; // of the last stored runs, the newest last
  today: DateStr;
  week: 'current' | 'next'; // 'next' is Aldi's preview
}

const LEAST_FOOD = { current: 40, next: 20 };
const KEPT = 8;

export function checkHealth(
  result: ReadResult,
  { foodCounts, today, week }: History,
): { reason: Reason | null; thin: boolean } {
  const counts = foodCounts.slice(-KEPT).sort((a, b) => a - b);
  const median =
    counts.length === 0
      ? 0
      : (counts[Math.floor((counts.length - 1) / 2)]! + counts[Math.ceil((counts.length - 1) / 2)]!) / 2;
  const thin = counts.length < 2 || result.food < 0.8 * median;
  const fail = (reason: Reason) => ({ reason, thin });

  if (result.branchMatched !== null && result.branchMatched < 0.6) return fail('branch');
  // the preview is shorter by its nature, so only the fixed minimum applies to it
  if (result.food < LEAST_FOOD[week] || (week === 'current' && result.food < 0.4 * median))
    return fail('tooFew');
  if (result.noPrice > 0.1 * result.food) return fail('badPrices');
  if (result.baseChecked >= 20 && result.baseAgreed < 0.9 * result.baseChecked) return fail('badPrices');
  if (result.badItems > 0.1 * result.food) return fail('badItems');

  const { monday, sunday } = calendarWeek(today);
  const first = week === 'current' ? monday : addDays(monday, 7);
  const last = week === 'current' ? sunday : addDays(sunday, 7);
  if (!result.offers.some((o) => overlaps(o.validFrom, o.validTo, first, last))) return fail('wrongWeek');
  return { reason: null, thin };
}
