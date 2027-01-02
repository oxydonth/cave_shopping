// Nothing is tapped by accident: when something opens, appears or moves, taps on the
// page do nothing for a moment, so the second of a double tap is lost. Not on the tabs:
// there the guard of the whole app looks after the same place, and every other tap counts.
// The bar leaving by itself moves no row, so only taps where it stood are lost.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { takeBarPlace } from '../base/bar.ts';

export const GUARD_MS = 500;

/** `shown` names what is on the page and in which order; `bar` is the bar now up, or none. */
export function useTapGuard(shown: string, bar: object | null): void {
  // Until when the page ignores taps.
  const deaf = useRef(0);
  const last = useRef<{ shown: string; bar: object | null }>(null);
  // Where a bar stood that has just left: only there is something else under a finger.
  const gap = useRef({ until: 0, top: 0, bottom: 0 });
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { shown, bar };
    const until = performance.now() + GUARD_MS;
    const stood = takeBarPlace();
    if (was && was.shown === shown && was.bar && !bar && stood)
      gap.current = { until, top: stood.top, bottom: stood.bottom };
    else if (!was || was.shown !== shown || was.bar !== bar) deaf.current = until;
  }, [shown, bar]);
  useEffect(() => {
    const swallow = (event: MouseEvent) => {
      const target = event.target as Element;
      // Enter in a field still sends what was typed.
      if (event.detail === 0 && target.matches('[type=submit]')) return;
      const now = performance.now();
      const { until, top, bottom } = gap.current;
      const isWhereBarStood = now < until && event.clientY >= top && event.clientY <= bottom;
      if ((now >= deaf.current && !isWhereBarStood) || target.closest('nav')) return;
      event.preventDefault();
      event.stopPropagation();
    };
    // Ahead of everything else, sheets and links included.
    window.addEventListener('click', swallow, true);
    return () => window.removeEventListener('click', swallow, true);
  }, []);
}
