// Keeps the app's own pages and code on the phone, so Site mode opens without signal.
// Answers from /api are never stored here.
const CACHE = 'talenmark-1';
const parts = (text) => [...new Set(text.match(/\/assets\/[\w.-]+/g) || [])];

async function keep(html) {
  const cache = await caches.open(CACHE); const want = new Set(parts(html));
  for (const u of [...want]) {
    let r = await cache.match(u); if (!r) { r = await fetch(u); if (!r.ok) throw new Error(u); await cache.put(u, r.clone()); }
    if (u.endsWith('.css')) for (const f of parts(await r.text())) { want.add(f); if (!(await cache.match(f))) { const x = await fetch(f); if (x.ok) await cache.put(f, x); } }
  }
  await cache.put('/', new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  for (const k of await cache.keys()) { const p = new URL(k.url).pathname; if (p.startsWith('/assets/') && !want.has(p)) await cache.delete(k); }
}
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(fetch('/app/site').then((r) => r.text()).then(keep)); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') {
    const net = fetch(e.request); e.waitUntil(net.then((r) => (r.ok && /html/.test(r.headers.get('Content-Type')) ? r.clone().text().then(keep) : null)).catch(() => {}));
    e.respondWith(Promise.race([net, new Promise((_, no) => { setTimeout(no, 4000); })]).then((r) => (r.status >= 500 ? Promise.reject(r) : r)).catch(async () => (await caches.match('/')) || net));
  } else if (u.pathname.startsWith('/assets/') || u.pathname === '/mark.svg') {
    e.respondWith(caches.match(u.pathname).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok && u.pathname === '/mark.svg') { const c = r.clone(); caches.open(CACHE).then((x) => x.put('/mark.svg', c)); } return r; })));
  }
});
