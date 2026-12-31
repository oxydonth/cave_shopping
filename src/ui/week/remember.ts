// What the week page shows, kept while a recipe or the swap screen is open.
import { useState } from 'react';
import type { DateStr } from '../../domain/types.ts';
import type { AppPort } from '../port.ts';

export interface WeekShown {
  next: boolean;
  /** The open days; `undefined`: today in this week, none in the next. */
  open?: readonly DateStr[] | undefined;
  /** The day last used: in view again on coming back. */
  day?: DateStr | undefined;
  /** The meal to give the focus back to, after its dish was swapped. */
  focus?: string | undefined;
  earlier: boolean;
}

const shown = new WeakMap<AppPort, WeekShown>();
const read = (port: AppPort): WeekShown => shown.get(port) ?? { next: false, earlier: false };

export const rememberWeek = (port: AppPort, patch: Partial<WeekShown>): void =>
  void shown.set(port, { ...read(port), ...patch });

/** Opens one more day of one of the two weeks. */
export function openDay(
  port: AppPort,
  { next, day, today }: { next: boolean; day: DateStr; today: DateStr },
) {
  const was = read(port);
  const open = was.next === next ? was.open : undefined;
  const start = open ?? (next ? [] : [today]);
  rememberWeek(port, { next, day, open: start.includes(day) ? start : [...start, day] });
}

export function useWeekShown(port: AppPort): [WeekShown, (patch: Partial<WeekShown>) => void] {
  const [value, setValue] = useState(() => read(port));
  return [
    value,
    (patch) => {
      rememberWeek(port, patch);
      setValue(read(port));
    },
  ];
}
