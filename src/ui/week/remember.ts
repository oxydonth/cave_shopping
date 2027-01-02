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
  /** The day the page was drawn on, and the first day of its week. */
  seen?: { today: DateStr; start: DateStr };
}

const shown = new WeakMap<AppPort, WeekShown>();
const read = (port: AppPort): WeekShown => shown.get(port) ?? { next: false, earlier: false };

export const rememberWeek = (port: AppPort, patch: Partial<WeekShown>): void =>
  void shown.set(port, { ...read(port), ...patch });

/**
 * What the page has to change after midnight, or `null`: today is open, and a week that was the
 * next one and has begun is this one. The days opened by hand stay as they are.
 */
export function newDay(shown: WeekShown, today: DateStr, start: DateStr): Partial<WeekShown> | null {
  const { seen, next, open } = shown;
  if (seen?.today === today && seen.start === start) return null;
  const patch = { seen: { today, start } };
  // The same day: only the week was planned anew.
  if (!seen || seen.today === today) return patch;
  const stillNext = next && seen.start === start;
  const add = open && !stillNext && !open.includes(today);
  return { ...patch, next: stillNext, ...(add && { open: [...open, today] }) };
}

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
