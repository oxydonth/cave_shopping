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
const tell = () => {
  for (const listener of listeners) listener();
};
const set = (bar: Bar | null) => {
  current = bar;
  tell();
};
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};
const get = () => current;

// Where the bar of a page stood when it last left, for a page that minds the taps there.
let left: DOMRect | null = null;
/** Called with the bar while it still stands. Not for one in a sheet: a sheet shrinks and moves. */
export const noteBarLeaving = (bar: Element): void => {
  // Its parent: the bar itself may still be moving in.
  left = bar.closest('dialog') ? null : bar.parentElement!.getBoundingClientRect();
};
export const takeBarPlace = (): DOMRect | null => {
  const was = left;
  left = null;
  return was;
};

export const showBar = (bar: Bar): void => set({ ...bar });
export const hideBar = (): void => set(null);
export const useBar = (): Bar | null => useSyncExternalStore(subscribe, get, get);

// An open sheet makes the page behind it inert, so the bar shows inside the top one.
// One that was up when the sheet opened waits until it closes: a sheet opens with its
// own title in sight.
let sheets: readonly { id: string; before: Bar | null }[] = [];
export function addSheet(id: string): () => void {
  sheets = [...sheets, { id, before: current }];
  tell();
  return () => {
    sheets = sheets.filter((other) => other.id !== id);
    tell();
  };
}
/** The bar for the outlet of the sheet `id`, or of the page (`null`). */
export function useBarIn(id: string | null): Bar | null {
  const get = () => {
    const top = sheets.at(-1);
    return (top?.id ?? null) === id && current !== top?.before ? current : null;
  };
  return useSyncExternalStore(subscribe, get, get);
}
