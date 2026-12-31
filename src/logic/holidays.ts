import type { DateStr, Settings } from '../domain/types.ts';
import { notBuilt } from './not-built.ts';

export { weekStartOf } from '../domain/dates.ts';

/** `region` is the two-letter code of a federal state, or null for the nationwide holidays only. */
export const shopOpen: (date: DateStr, region: string | null) => boolean = () => notBuilt('shopOpen');

/** The last open day before the week starts, at best the regular shopping weekday itself. */
export const shoppingDayFor: (
  weekStart: DateStr,
  weekday: Settings['shoppingWeekday'],
  region: string | null,
) => DateStr = () => notBuilt('shoppingDayFor');
