// Fuelofit Service Worker (066d)
// - index.html / Navigation: NETZWERK ZUERST (cache:'no-cache', ETag-Revalidierung); Antwort wird als
//   Offline-Rückfall abgelegt. Gecachte Version wird nur ausgeliefert, wenn das Netz fehlschlägt.
// - Firebase-SDK unter /firebasejs/<Version>/ (Version in der URL = unveränderlich): Cache zuerst.
// - Manifest und App-Icons (075): NETZWERK ZUERST, Cache nur als Offline-Rückfall. Alles andere (Firestore, Auth, Functions, APIs): nicht angefasst.
// Notausschalter: App mit ?sw=off öffnen (index.html) oder diese Datei durch ein Abmelde-Skript ersetzen.
const SHELL_CACHE = 'fuelofit-shell-v3';
const STATIC_CACHE = 'fuelofit-static-v3';
const KEEP = [SHELL_CACHE, STATIC_CACHE];
const ICON_FILES = ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'icon-monochrome.svg',
  'apple-touch-icon-180.png', 'favicon-32.png', 'favicon.svg'];

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => !KEEP.includes(k)).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isSdk(url) {
  return url.hostname === 'www.gstatic.com' && /^\/firebasejs\/\d+\.\d+\.\d+\//.test(url.pathname);
}
function isAppIcon(url) {
  return url.origin === self.location.origin && ICON_FILES.includes(url.pathname.split('/').pop());
}

async function networkFirst(req, cacheName, fetchOpts) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req.url, fetchOpts);
    if (res && res.ok) cache.put(req.url, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await cache.match(req.url);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(req.url);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok) cache.put(req.url, res.clone()).catch(() => {});
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (isSdk(url)) { e.respondWith(cacheFirst(req)); return; }
  if (isAppIcon(url)) { e.respondWith(networkFirst(req, STATIC_CACHE, { cache: 'no-cache' })); return; }

  const sameOrigin = url.origin === self.location.origin;
  const isPage = sameOrigin && (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/'));
  if (isPage) {
    // Query (z. B. ?sw=off) nicht Teil des Cache-Schlüssels: immer unter dem Pfad ablegen
    const key = new Request(url.origin + url.pathname);
    e.respondWith(networkFirst(key, SHELL_CACHE, { cache: 'no-cache', credentials: 'same-origin' }).then(r => r, () => Response.error()));
    return;
  }
  if (sameOrigin && url.pathname.endsWith('manifest.json')) {
    e.respondWith(networkFirst(req, SHELL_CACHE, { cache: 'no-cache' }));
    return;
  }
  // übrige Anfragen (Firestore/Auth/Functions/Fremd-APIs): Browser-Standard
});
