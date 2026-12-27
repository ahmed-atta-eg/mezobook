/* MezoBook service worker — شبكة أولًا للصفحات والسكربتات، وكاش للأوفلاين بس.
   رقم الكاش بيتغير مع كل نشر عشان أي جهاز يجيب النسخة الجديدة أول ما يفتح. */
const CACHE = 'mezobook-v2.0.15';
const SHELL = ['/mezobook/', '/mezobook/gerd/', '/mezobook/jomla/', '/mezobook/screens/'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => null)))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isFresh(url) {
  return /\.(html?|js|css|json|webmanifest)$/i.test(url.pathname) || url.pathname.endsWith('/');
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (!url.pathname.startsWith('/mezobook/')) return;

  if (isFresh(url)) {
    /* الشبكة الأول: أي تحديث بيوصل فورًا. الكاش للأوفلاين بس. */
    e.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || new Response('offline', { status: 503 })))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }))
  );
});
