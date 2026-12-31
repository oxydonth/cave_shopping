// A ticked row stays where it is, struck through, until a moment after the last tick:
// whoever taps the row below next hits what was there.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Id } from '../../domain/types.ts';
import { showBar, type Bar } from '../base/index.ts';

export const LINGER_MS = 1000;

/** Which section each lingering row stays in: the trolley, or its aisle. */
export type Lingering = ReadonlyMap<Id, boolean>;

const rowIdOf = (el: Element | null | undefined) =>
  el?.closest('li')?.querySelector('[data-row]')?.getAttribute('data-row') ?? null;

export function useLinger(area: RefObject<HTMLElement | null>) {
  const [lingering, setLingering] = useState<Lingering>(new Map());
  const held = useRef(new Map<Id, boolean>());
  const bar = useRef<Bar | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const focusNext = useRef<Id | null>(null);

  /** The rows move now; the bar about the last tick shows with it, unless dropped. */
  const settle = useCallback(
    (quietly = false) => {
      clearTimeout(timer.current);
      // A checkbox that leaves takes the keyboard's place with it.
      const active = document.activeElement;
      const focused = rowIdOf(active);
      // Only for the keyboard: after a tap a focus ring would only be in the way.
      if (focused !== null && held.current.has(focused) && active!.matches(':focus-visible')) {
        const all = [...(area.current?.querySelectorAll('[data-row]') ?? [])].map((el) =>
          el.getAttribute('data-row')!,
        );
        const at = all.indexOf(focused);
        const stays = (id: Id) => !held.current.has(id);
        focusNext.current = all.slice(at + 1).find(stays) ?? all.slice(0, at).findLast(stays) ?? null;
      }
      if (bar.current && !quietly) showBar(bar.current);
      bar.current = null;
      held.current = new Map();
      setLingering(held.current);
    },
    [area],
  );

  useEffect(() => {
    const id = focusNext.current;
    if (id === null) return;
    focusNext.current = null;
    const row = [...(area.current?.querySelectorAll('[data-row]') ?? [])].find(
      (el) => el.getAttribute('data-row') === id,
    );
    row?.closest('li')?.querySelector('input')?.focus();
  });

  // Leaving the list within the moment: Undo is still offered.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (bar.current) showBar(bar.current);
      bar.current = null;
    },
    [],
  );

  const linger = (id: Id, inTrolley: boolean, after: Bar) => {
    clearTimeout(timer.current);
    bar.current = after;
    held.current = new Map(held.current);
    if (!held.current.has(id)) held.current.set(id, inTrolley);
    setLingering(held.current);
    timer.current = setTimeout(settle, LINGER_MS);
  };

  return { lingering, linger, settle };
}
