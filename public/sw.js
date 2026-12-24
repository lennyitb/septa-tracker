// Keeps a copy of the page itself so a pinned trip still opens with no signal
// (the phone may have closed the app while underground). The network always
// wins when it answers; the copy is only a fallback. Live data is never cached.
const CACHE = 'shell-1';
const SHELL = ['./', 'app.js', 'go.js', 'style.css', 'icon.svg'];
const SLOW_MS = 4000;

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  const fresh = fetch(e.request).then(async (res) => {
    if (res.ok) { const copy = res.clone(); await (await caches.open(CACHE)).put(e.request, copy); }
    return res;
  });
  e.waitUntil(fresh.catch(() => {}));
  const slow = new Promise((_, no) => setTimeout(no, SLOW_MS));
  e.respondWith(Promise.race([fresh, slow]).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || fresh));
});
