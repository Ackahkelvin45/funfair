// FunFair scanner service worker: makes /scan open and work with no connection.
// Bump CACHE to force phones to drop old files.
const CACHE = 'funfair-v1';
const PAGES = ['/scan']; // pages kept for offline use

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) =>
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })()),
);

// The page tells us which scripts it loaded before this worker was running, so we can cache them too.
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'cache') return;
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(e.data.urls.map(async (u) => {
      const path = new URL(u, location.origin).pathname;
      if (!PAGES.includes(path) && (await cache.match(u))) return;
      try {
        const r = await fetch(u, { credentials: 'same-origin' });
        if (r.ok && !r.redirected) await cache.put(PAGES.includes(path) ? path : u, r);
      } catch {}
    }));
  })());
});

const put = (key, res) => caches.open(CACHE).then((c) => c.put(key, res));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // API calls, form posts and other origins always go to the network (the page handles offline itself)
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  // Build files never change for a given URL: cache first
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => { if (r.ok) put(req, r.clone()); return r; })));
    return;
  }

  // Pages: network first (4s), fall back to the saved scanner page
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const r = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 4000))]);
        if (PAGES.includes(url.pathname) && r.ok && !r.redirected) put(url.pathname, r.clone());
        return r;
      } catch {
        return (await caches.match(url.pathname)) || (await caches.match('/scan')) || Response.error();
      }
    })());
    return;
  }

  // Icons and manifest: serve saved copy, refresh in the background
  if (url.pathname === '/manifest.webmanifest' || url.pathname.startsWith('/pwa-icon/')) {
    e.respondWith(caches.match(req).then((hit) => {
      const net = fetch(req).then((r) => { if (r.ok) put(req, r.clone()); return r; });
      return hit || net;
    }));
  }
});
