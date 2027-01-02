// How much a shop's offers can be relied on for the day of the trip (WP-10, "Offer data").
import type { DateStr, OfferCoverage } from '../../domain/types.ts';

/** Older than this, offers are shown with their age and a new check is suggested. */
export const OLD_HOURS = 60;

export interface Freshness {
  status: OfferCoverage['status'];
  /** Only with `complete` and `partial`. */
  old: boolean;
  checkedAt: string | null;
}

/** `coverage`: the rows of one shop. What is not said about the day of the trip is unchecked. */
export function freshness(coverage: readonly OfferCoverage[], tripDay: DateStr | null, now: Date): Freshness {
  const row = coverage.find((one) => one.validOn === tripDay);
  if (!row || row.status === 'unchecked') return { status: 'unchecked', old: false, checkedAt: null };
  const { status, checkedAt } = row;
  const hours = checkedAt === null ? 0 : (now.getTime() - Date.parse(checkedAt)) / 3_600_000;
  return { status, old: hours > OLD_HOURS, checkedAt };
}
