// Imported by the generated service worker. After an update, tabs that still run
// an earlier build must find its files, which the server and the new precache no
// longer have. Asset names carry a hash of their content, so any copy is right.
const PREVIOUS = 'cave_shopping:previous';
// Files, not releases: enough for several releases, and a bound on the space.
const KEPT = 60;

async function keep() {
  // Before the new worker activates, the precache still holds the running build.
  const names = (await caches.keys()).filter((name) => name.includes('-precache-'));
  const previous = await caches.open(PREVIOUS);
  for (const name of names) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      if (!new URL(request.url).pathname.startsWith('/assets/')) continue;
      const response = await cache.match(request);
      if (response) await previous.put(request, response);
    }
  }
  const all = await previous.keys();
  for (const request of all.slice(0, Math.max(0, all.length - KEPT))) await previous.delete(request);
}

self.addEventListener('install', (event) => event.waitUntil(keep()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  if (!url.pathname.startsWith('/assets/')) return;
  // This listener comes first; the precache route must not answer as well.
  event.stopImmediatePropagation();
  event.respondWith(
    caches.match(event.request, { ignoreVary: true }).then((hit) => hit ?? fetch(event.request)),
  );
});
