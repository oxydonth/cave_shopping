// What the week page shows, kept while a recipe or the swap screen is open.
import { useState } from 'react';
import type { DateStr } from '../../domain/types.ts';
import type { AppPort } from '../port.ts';

export interface WeekShown {
  next: boolean;
  /** The open day; `null`: all closed; `undefined`: today. */
  day?: DateStr | null | undefined;
  earlier: boolean;
}

const shown = new WeakMap<AppPort, WeekShown>();
const read = (port: AppPort): WeekShown => shown.get(port) ?? { next: false, earlier: false };

export const rememberWeek = (port: AppPort, patch: Partial<WeekShown>): void =>
  void shown.set(port, { ...read(port), ...patch });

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
