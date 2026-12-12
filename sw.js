/* Offline ishlash: avval internetdan, bo'lmasa keshdan */
const C = 'mnemo-v3';
const FILES = ['./', 'index.html', 'app.js', 'manifest.json', 'icon.svg',
  'words/p1.js', 'words/p2.js', 'words/p3.js', 'words/p4.js', 'words/p5.js', 'access.js', 'words/rank.js'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(FILES)).catch(() => {})); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })   // HTTP keshni chetlab, har safar yangisini tekshiradi
      .then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('index.html')))
  );
});
