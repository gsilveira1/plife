/*
 * Extra handlers imported by the generated service worker (astro.config.mjs, `workbox.importScripts`).
 *
 * 1. Background Sync: when the browser fires the `sync` event for the outbox tag, the worker asks every
 *    open page to flush its outbox (`src/offline/outbox.ts`).
 * 2. Per-link manifest: the browser fetches the manifest without custom headers. The worker reads the
 *    link token from the URL of the page that requested it (`/l/<token>`) and adds `X-Link-Token`
 *    (`src/features/link/manifest.ts`).
 */
const OUTBOX_SYNC_TAG = 'personallife-outbox';
const LINK_MANIFEST_PATH = '/v1/link/manifest.webmanifest';

self.addEventListener('sync', (event) => {
  if (event.tag !== OUTBOX_SYNC_TAG) return;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) client.postMessage({ type: 'outbox-sync' });
    }),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.pathname !== LINK_MANIFEST_PATH) return;
  event.respondWith(
    (async () => {
      const client = event.clientId ? await self.clients.get(event.clientId) : null;
      const match = client ? /\/l\/([^/?#]+)/.exec(new URL(client.url).pathname) : null;
      const headers = new Headers(event.request.headers);
      if (match) headers.set('X-Link-Token', match[1]);
      return fetch(new Request(event.request, { headers, mode: 'cors', credentials: 'omit' }));
    })(),
  );
});
