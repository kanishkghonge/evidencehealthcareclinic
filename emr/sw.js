/* Service worker: lets ClinicMate open and work without internet after the first visit.
   App files: network first (always fresh when online), cache when offline.
   data/ (medicine lists): cache first, they rarely change. Bump DATA_V after regenerating data/.
   Patient data is never here: it lives in IndexedDB. */
const DATA_V = 'd1';
const APP_CACHE = 'emr-app';
const DATA_CACHE = 'emr-data-' + DATA_V;
const CORE = ['./', 'index.html', 'app.css', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'medcortico-logo.svg', 'manifest.webmanifest', 'js/main.js', 'js/db.js', 'js/util.js', 'js/state.js', 'js/rx.js', 'js/panels.js', 'js/clinic.js', 'js/consult.js', 'js/settings.js', 'js/reports.js', 'js/fhir.js', 'js/cloud.js', 'js/cloud-config.js', 'js/intake.js', 'data/complaints.json', 'data/investigations.json', 'data/advice.json'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(APP_CACHE);
    await Promise.all(CORE.map((u) => fetch(new Request(u, { cache: 'no-cache' })).then((r) => r.ok && c.put(u, r)).catch(() => {})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== APP_CACHE && k !== DATA_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/data/meds/')) {
    e.respondWith((async () => {
      const c = await caches.open(DATA_CACHE);
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r;
    })());
    return;
  }
  e.respondWith((async () => {
    const c = await caches.open(APP_CACHE);
    try {
      const r = await Promise.race([fetch(new Request(req, { cache: 'no-cache' })), new Promise((_, j) => setTimeout(() => j(new Error('slow')), 6000))]);
      if (r.ok) c.put(req, r.clone());
      return r;
    } catch {
      return (await c.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' && (await c.match('./'))) || Response.error();
    }
  })());
});
