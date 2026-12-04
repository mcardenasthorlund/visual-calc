/*
 * VisualCalc network-only service worker — v0.5-beta.
 *
 * The version constant below is intentionally part of the worker bytes: bumping
 * it forces browsers to detect a new service worker and replace the previous one
 * on the next load, without caching any application asset.
 *
 * The app intentionally does not cache anything: every request goes to the
 * network with `cache: 'no-store'`, so a deployed change is visible on the next
 * load without waiting for a service worker update or clearing site data.
 *
 * The file keeps the `ngsw-worker.js` name so installations created with the
 * previous Angular service worker automatically update to this one, which clears
 * all old caches and takes control immediately.
 */
const VERSION = 'v0.5-beta';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Remove caches left behind by the previous Angular service worker.
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      await self.clients.claim();
      console.info(`[VisualCalc] network-only service worker ${VERSION}`);
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') {
    return;
  }

  event.respondWith(
    (async () => {
      try {
        return await fetch(event.request, { cache: 'no-store' });
      } catch {
        return new Response(
          'VisualCalc necesita conexión a internet. Este modo no guarda copias offline.',
          {
            status: 503,
            statusText: 'Offline',
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'X-VisualCalc-Version': VERSION,
            },
          },
        );
      }
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'GET_VERSION' && event.source) {
    event.source.postMessage({ type: 'VERSION', version: VERSION });
  }
});
