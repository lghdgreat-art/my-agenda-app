/* Keeps the app's own files on the device, so it opens without internet. Agenda data never passes through here. */
const V = 'mawaeedi-4bc6756f0ae6', FILES = ['./', 'web.js?v=1b437e4a52', 'native.js?v=99808b532c', 'live.js?v=8374e6ac3b', 'rules.json', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'fonts/alexandria-arabic-wght-normal.woff2', 'fonts/alexandria-latin-ext-wght-normal.woff2', 'fonts/alexandria-latin-wght-normal.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('mawaeedi-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  const page = e.request.mode === 'navigate';
  e.respondWith(caches.open(V).then(async c => {
    const kept = await c.match(page ? './' : e.request, {ignoreSearch: page});
    if (!page) return kept || fetch(e.request);
    /* the newest page when there is a connection, the kept one after three seconds or offline */
    const fresh = fetch(e.request).then(r => { if (!r.ok) throw r; return r });
    return kept ? Promise.race([fresh, new Promise((_, no) => setTimeout(no, 3000))]).catch(() => kept) : fresh;
  }));
});
