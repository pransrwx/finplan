// FinPlan service worker. Bump VERSION on every release so clients see "Update available".
importScripts('./precache.js');

const VERSION = '1.1.0-2';
const SHELL_CACHE = 'finplan-shell-' + VERSION;
const VENDOR_CACHE = 'finplan-vendor-tesseract-7.0.0';
const KEEP = [SHELL_CACHE, VENDOR_CACHE];

self.addEventListener('install', (event) => {
  // No skipWaiting here: the new version waits until the user taps Reload.
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(self.FINPLAN_PRECACHE.map((u) => new Request(u, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('finplan-') && !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never handle or cache cross-origin requests (e.g. the optional CoinGecko price lookup).
  if (url.origin !== self.location.origin) return;
  const isVendor = url.pathname.includes('/vendor/tesseract/');
  const cacheName = isVendor ? VENDOR_CACHE : SHELL_CACHE;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(req, { ignoreSearch: !isVendor });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await cache.match(new URL('./index.html', self.registration.scope).href);
        if (shell) return shell;
      }
      try {
        const res = await fetch(req);
        if (res && res.ok && res.type === 'basic') {
          // Lazily cache vendor OCR files on first scan, and any other same-origin GET.
          cache.put(req, res.clone()).catch(() => {});
        }
        return res;
      } catch (e) {
        if (req.mode === 'navigate') {
          const shell = await caches.match(new URL('./index.html', self.registration.scope).href);
          if (shell) return shell;
        }
        return new Response('Offline', { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/plain' } });
      }
    })(),
  );
});
