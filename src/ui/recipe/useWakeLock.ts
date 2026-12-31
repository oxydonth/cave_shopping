// Keeps the screen on while a page is open. The browser drops the lock whenever the
// page is hidden, and may drop it while it shows (low battery): then it is asked for
// again, and after a few times the page stops saying that the screen stays on.
import { useEffect, useState } from 'react';

export type WakeState = 'asking' | 'on' | 'refused';

const AGAIN = 3;

export function useWakeLock(): WakeState {
  const [state, setState] = useState<WakeState>(() => ('wakeLock' in navigator ? 'asking' : 'refused'));

  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    let gone = false;
    let drops = 0;
    const ask = async () => {
      if (document.visibilityState !== 'visible' || asking || (lock && !lock.released)) return;
      asking = true;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (gone) return void next.release();
        lock = next;
        next.addEventListener('release', () => dropped(next));
        setState('on');
      } catch {
        if (!gone) setState('refused');
      } finally {
        asking = false;
      }
    };
    const dropped = (which: WakeLockSentinel) => {
      if (gone || lock !== which) return;
      lock = null;
      // Hidden: asked again when the page shows.
      if (document.visibilityState !== 'visible') return setState('asking');
      if (++drops > AGAIN) return setState('refused');
      void ask();
    };
    const shown = () => {
      drops = 0;
      void ask();
    };
    document.addEventListener('visibilitychange', shown);
    void ask();
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', shown);
      void lock?.release();
    };
  }, []);

  return state;
}
