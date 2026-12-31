// Keeps the screen on while a page is open. The browser drops the lock whenever the
// page is hidden, so it is asked for again when the page shows.
import { useEffect, useState } from 'react';

export type WakeState = 'asking' | 'on' | 'refused';

export function useWakeLock(): WakeState {
  const [state, setState] = useState<WakeState>(() => ('wakeLock' in navigator ? 'asking' : 'refused'));

  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    const ask = async () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (gone) return void next.release();
        lock = next;
        setState('on');
      } catch {
        if (!gone) setState('refused');
      }
    };
    const shown = () => void ask();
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
