// Imported by the generated service worker, so these listeners run before
// workbox's. After an update, tabs that still run an earlier build must find its
// files, which the server and the new precache no longer have. Asset names carry
// a hash of their content, so any copy is right.
const PREVIOUS = 'cave_shopping:previous';
// Files, not releases: enough for several releases, and a bound on the space.
const KEPT = 60;

/** Puts a copy aside, dropping the oldest kept files while space is short. */
async function put(previous, request, response) {
  for (;;) {
    try {
      return await previous.put(request, response.clone());
    } catch (error) {
      const [oldest] = await previous.keys();
      if (error.name !== 'QuotaExceededError' || !oldest) throw error;
      await previous.delete(oldest);
    }
  }
}

/** Copies what the new build, listed in workbox's install result, does not have. */
async function keep({ updatedURLs, notUpdatedURLs }) {
  const current = new Set([...updatedURLs, ...notUpdatedURLs]);
  const previous = await caches.open(PREVIOUS);
  for (const name of (await caches.keys()).filter((name) => name.includes('-precache-'))) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      if (current.has(request.url) || !new URL(request.url).pathname.startsWith('/assets/')) continue;
      const response = await cache.match(request);
      if (response) await put(previous, request, response);
    }
  }
  const all = await previous.keys();
  for (const request of all.slice(0, Math.max(0, all.length - KEPT))) await previous.delete(request);
}

let first = false;

self.addEventListener('install', (event) => {
  first = !self.registration.active;
  // Copy only after the precache has all its files, so that the copies never take
  // the space the update needs, and their failure never fails the install.
  // Workbox hands its work to `waitUntil` after this listener.
  const waitUntil = event.waitUntil.bind(event);
  event.waitUntil = (work) =>
    waitUntil(
      Promise.resolve(work).then(
        (result) => result?.updatedURLs && keep(result).catch(() => {}),
        async (error) => {
          // The update wins: without the kept files the next attempt has room.
          if (error?.name === 'QuotaExceededError') {
            // Entry by entry: a deleted cache can keep its space for a while.
            const previous = await caches.open(PREVIOUS);
            for (const request of await previous.keys()) await previous.delete(request);
          }
          throw error;
        },
      ),
    );
});

// On the first install only, so no update is ever forced: a tab that never
// reloads is then covered too.
self.addEventListener('activate', (event) => {
  if (first) event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  if (event.request.mode === 'navigate') {
    // If the stored page is gone and the server has a newer release, workbox's
    // fetch fails its integrity check. The server's page, whole, is then right.
    const respondWith = event.respondWith.bind(event);
    event.respondWith = (answer) => respondWith(Promise.resolve(answer).catch(() => fetch(event.request)));
    return;
  }
  if (!url.pathname.startsWith('/assets/')) return;
  // The precache route must not answer as well.
  event.stopImmediatePropagation();
  event.respondWith(
    caches.match(event.request, { ignoreVary: true }).then((hit) => hit ?? fetch(event.request)),
  );
});
