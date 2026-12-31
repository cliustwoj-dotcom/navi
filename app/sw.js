// 항상 새 파일을 먼저 받고, 인터넷이 없거나 신호가 약해 4초 안에 못 받으면 저장해 둔 파일을 쓴다.
// 첫 화면을 저장해 둔 것으로 열었으면 나머지도 저장해 둔 것으로 열어, 새 파일과 옛 파일이 섞이지 않게 한다.
const CACHE = 'navi-shell';
const SHELL = ['./', 'style.css', 'js/app.js', 'js/plan.js', 'js/solver.js', 'js/store.js', 'js/tmap.js', 'js/places.js', 'js/route.js', 'js/ui.js', 'js/splash.js', 'vendor/leaflet.js', 'vendor/leaflet.css', 'manifest.webmanifest', 'icons/icon-192.png'];

let weak = false;
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const page = e.request.mode === 'navigate';
    if (page) weak = false;
    const kept = weak && await cache.match(e.request, { ignoreSearch: true });
    if (kept) return kept;
    try {
      const fresh = await fetch(e.request, { cache: 'no-cache', ...(page && { signal: AbortSignal.timeout(4000) }) });
      if (fresh.ok) await cache.put(e.request, fresh.clone());
      return fresh;
    } catch (error) {
      const saved = await cache.match(e.request, { ignoreSearch: true });
      if (saved) {
        if (page) weak = true;
        return saved;
      }
      throw error;
    }
  })());
});
