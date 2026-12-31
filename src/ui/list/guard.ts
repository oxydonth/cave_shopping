// Nothing is tapped by accident: when something opens, appears or moves, taps on the
// page do nothing for a moment, so the second of a double tap is lost. Not on the tabs:
// there the guard of the whole app looks after the same place, and every other tap counts.
import { useEffect, useLayoutEffect, useRef } from 'react';

export const GUARD_MS = 500;

/** `shown` names what is on the page and in which order; `bar` is the bar now up, or none. */
export function useTapGuard(shown: string, bar: object | null): void {
  // Until when the page ignores taps.
  const deaf = useRef(0);
  const last = useRef<{ shown: string; bar: object | null }>(null);
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { shown, bar };
    if (!was || was.shown !== shown || was.bar !== bar) deaf.current = performance.now() + GUARD_MS;
  }, [shown, bar]);
  useEffect(() => {
    const swallow = (event: MouseEvent) => {
      const target = event.target as Element;
      // Enter in a field still sends what was typed.
      if (event.detail === 0 && target.matches('[type=submit]')) return;
      if (performance.now() >= deaf.current || target.closest('nav')) return;
      event.preventDefault();
      event.stopPropagation();
    };
    // Ahead of everything else, sheets and links included.
    window.addEventListener('click', swallow, true);
    return () => window.removeEventListener('click', swallow, true);
  }, []);
}
