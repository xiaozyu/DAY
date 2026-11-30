// App shell cache: same-origin static files use network-first with cache fallback (updates arrive right away, still opens offline)
// Supabase API / signed image URLs are not cached
const CACHE = 'ourdays-v1';
const SHELL = ['./', './index.html', './css/app.css', './js/app.js', './js/backend-local.js', './js/backend-supabase.js',
  './config.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-180.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) {
    e.respondWith(fetch(e.request).then((r) => {
      const cp = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))));
  } else if (u.hostname === 'esm.sh') {
    // supabase-js library: cache-first
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
      const cp = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); return res;
    })));
  }
});
