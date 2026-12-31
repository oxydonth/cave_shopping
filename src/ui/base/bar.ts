// The one bar after a change, for all screens. `showBar` from anywhere.
import { useSyncExternalStore } from 'react';
import type { Id } from '../../domain/types.ts';
import type { BarAction } from './UndoBar.tsx';

export interface Bar {
  message: string;
  /** The `opId` to take back: adds "Undo". */
  undo?: Id;
  /** Before "Undo", such as "Change". */
  actions?: BarAction[];
}

export const BAR_MS = 8000;

let current: Bar | null = null;
const listeners = new Set<() => void>();
const set = (bar: Bar | null) => {
  current = bar;
  for (const listener of listeners) listener();
};
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};
const get = () => current;

export const showBar = (bar: Bar): void => set({ ...bar });
export const hideBar = (): void => set(null);
export const useBar = (): Bar | null => useSyncExternalStore(subscribe, get, get);
