// Money Timeline phone web app: keeps the page so it opens without a connection.
// The build fills in the version, so a new version gets a new cache and the old one is deleted.
// Your plan is not here: it is in the phone's own storage (src/hosts/phone-host.js) and is never sent anywhere.
const VERSION = '__VERSION__';
const CACHE = 'money-timeline-' + VERSION;
const FILES = ['./', './index.html', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(names => Promise.all(names.filter(n => n.startsWith('money-timeline-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
// the page and its files: network first (so a new version shows up), the saved copy when offline
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(hit => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())))
  );
});
