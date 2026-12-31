// An update waits until a person asks for it: a reload must not interrupt
// shopping or cooking. Only the tab that asked reloads; the others keep running,
// and public/sw-keep.js keeps their files.
//
// Not `useRegisterSW`: it reloads every open tab, stops listening for new
// workers after the first one that came from elsewhere, and does nothing on a
// first visit, where no worker controls the page yet.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { t } from '../i18n/index.ts';

const HOUR = 3_600_000;

let registration: ServiceWorkerRegistration | undefined;
/** The worker this page began with. */
let mine: ServiceWorker | null = null;
let started = false;
/** Counts the newer releases seen; "Later" hides the banner until the next one. */
let seen = 0;
let announced: ServiceWorker | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function announce(worker: ServiceWorker) {
  if (worker === announced) return;
  announced = worker;
  seen++;
  for (const listener of listeners) listener();
}

/** A worker that waits beside an active one belongs to a newer release. */
function look(found: ServiceWorkerRegistration) {
  if (found.waiting && found.active) announce(found.waiting);
}

function follow(found: ServiceWorkerRegistration) {
  const worker = found.installing;
  if (!worker) return;
  // The first install replaces nothing.
  const replaces = !!found.active;
  worker.addEventListener('statechange', () => {
    // Also if it activates at once because no tab is controlled: this page is old.
    if (worker.state === 'installed' && replaces) announce(worker);
  });
}

async function register() {
  const found = await navigator.serviceWorker.register('/sw.js');
  registration = found;
  mine = found.active ?? found.installing ?? found.waiting;
  found.addEventListener('updatefound', () => follow(found));
  follow(found);
  look(found);
  // Offline, the check fails; the next one comes anyway.
  const check = () =>
    void found.update().then(
      () => look(found),
      () => {},
    );
  setInterval(check, HOUR);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
}

function start() {
  // `dev` has no service worker.
  if (started || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  started = true;
  register().catch(() => {
    // Without a worker the app works, only not offline.
  });
}

function reload() {
  const waiting = registration?.waiting;
  // Nothing waits if another tab, or the lack of any controlled tab, let the new
  // worker in already.
  if (!waiting) return location.reload();
  waiting.addEventListener('statechange', () => {
    // `redundant`: an even newer one took its place, and the reload finds it.
    if (waiting.state === 'activated' || waiting.state === 'redundant') location.reload();
  });
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

/** Resolves when the worker no longer installs: it waits, works or was given up. */
const settled = (worker: ServiceWorker) =>
  new Promise<void>((done) => {
    const look = () => worker.state !== 'installing' && done();
    worker.addEventListener('statechange', look);
    look();
  });

/**
 * For "Update now", where the newer app may not have been looked for yet. `none`: there
 * is none, `unreachable`: nobody can tell; both leave the page as it is.
 */
export async function updateNow(): Promise<'reload' | 'none' | 'unreachable'> {
  let asked = true;
  try {
    await registration?.update();
    const worker = registration?.installing;
    if (worker) {
      await settled(worker);
      // Given up on the way, as some of its files did not arrive.
      asked = worker.state !== 'redundant';
    }
  } catch {
    asked = false;
  }
  // Without a worker only the server knows. Another worker than the first one is newer
  // than this page.
  if (!registration || registration.waiting || registration.active !== mine) {
    reload();
    return 'reload';
  }
  return asked ? 'none' : 'unreachable';
}

export function UpdateBanner() {
  const found = useSyncExternalStore(subscribe, () => seen);
  const [dismissed, setDismissed] = useState(0);
  useEffect(start, []);
  if (found <= dismissed) return null;
  return (
    <div className="update" role="status">
      <span>{t('app.updateAvailable')}</span>
      <button type="button" onClick={reload}>
        {t('app.reload')}
      </button>
      <button type="button" onClick={() => setDismissed(found)}>
        {t('app.later')}
      </button>
    </div>
  );
}
