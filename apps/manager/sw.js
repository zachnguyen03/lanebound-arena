// Offline play on phones. The build replaces __CORE__ with the page and every built script and style.
const CORE = self.__CORE__, CACHE = 'lanebound';
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  for (const r of await c.keys()) { const p = new URL(r.url).pathname; if (p.startsWith('/assets/') && !CORE.includes(p)) await c.delete(r); } // files of older builds
  await self.clients.claim();
})()));
const store = async (req, res) => { if (res.ok) await (await caches.open(CACHE)).put(req, res.clone()); return res; };
self.addEventListener('fetch', e => {
  const { request: req } = e, url = new URL(req.url);
  if (req.method !== 'GET' || !(url.origin === location.origin || /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname))) return;
  // The page: newest version when there is signal, the stored one after 3 s without an answer.
  if (req.mode === 'navigate') {
    const net = fetch(req).then(r => store('/', r));
    e.waitUntil(net.catch(() => {}));
    return e.respondWith(Promise.race([net, new Promise((_, no) => setTimeout(no, 3000))]).catch(async () => (await caches.match('/')) ?? net));
  }
  // Everything else: the stored copy first. Art refreshes in the background; built files never change under the same name.
  e.respondWith(caches.match(req).then(hit => {
    if (hit && url.pathname.startsWith('/assets/')) return hit;
    const net = fetch(req).then(r => store(req, r));
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  }));
});
