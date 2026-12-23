// Offline support. VERSION and FILES are written by tools/build-sw.mjs.
// Only the app's files live here; your data is in IndexedDB and is never touched by an update.
const VERSION = '09b008b29484';
const FILES = [
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/core/backup.js',
  './js/core/bag.js',
  './js/core/engine.js',
  './js/core/explain.js',
  './js/core/filters.js',
  './js/core/freshness.js',
  './js/core/grinders.js',
  './js/core/process.js',
  './js/core/profile.js',
  './js/core/recipe.js',
  './js/core/summary.js',
  './js/device.js',
  './js/store.js',
  './js/ui.js',
  './icons/bean-180.png',
  './icons/bean-192.png',
  './icons/bean-512-maskable.png',
  './icons/bean-512.png',
];
const PREFIX = 'v60-app-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache, so a version never mixes old and new files.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request.mode === 'navigate' ? './index.html' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
