// Nothing is tapped by accident: when something opens, appears or moves, taps do
// nothing for a moment, so the second of a double tap is lost.
import { useEffect, useLayoutEffect, useRef } from 'react';

export const GUARD_MS = 500;

/** `shown` names what is on the page and in which order; `bar` is the bar now up, or none. */
export function useTapGuard(shown: string, bar: object | null): void {
  // Until when the page ignores taps, and until when the tabs under it do as well.
  const deaf = useRef({ page: 0, all: 0 });
  const last = useRef<{ shown: string; bar: object | null }>(null);
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { shown, bar };
    const until = performance.now() + GUARD_MS;
    // On arriving here the tabs stay: the next tap may well be for another of them.
    if (!was) deaf.current.page = until;
    // Otherwise what a sheet or a row leaves bare under the finger may be a tab.
    else if (was.shown !== shown || was.bar !== bar) deaf.current.all = until;
  }, [shown, bar]);
  useEffect(() => {
    const swallow = (event: MouseEvent) => {
      const target = event.target as Element;
      // Enter in a field still sends what was typed.
      if (event.detail === 0 && target.matches('[type=submit]')) return;
      const now = performance.now();
      if (now >= deaf.current.all && (now >= deaf.current.page || !target.closest('main'))) return;
      event.preventDefault();
      event.stopPropagation();
    };
    // Ahead of everything else, sheets and links included.
    window.addEventListener('click', swallow, true);
    return () => window.removeEventListener('click', swallow, true);
  }, []);
}
