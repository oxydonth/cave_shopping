// Starts a comparison from the newest data of the port.
import type { DateStr, WeekInput } from '../../domain/types.ts';
import type { AppPort } from '../port.ts';
import { newest, optimiseInput } from './input.ts';
import { startSearch } from './search.ts';

export function begin(port: AppPort, today: DateStr, week: WeekInput): void {
  const s = port.getSnapshot();
  const now = newest(week, s, today);
  startSearch(now, optimiseInput(now, s, today, new Date()));
}
