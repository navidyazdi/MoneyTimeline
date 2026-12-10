// Money Timeline service worker: lets the browser install the Docker app, and keeps the last page for when the server is off.
// The server fills in VERSION, so a new version gets a new cache and the old one is deleted.
const VERSION = '__VERSION__';
const CACHE = 'money-timeline-' + VERSION;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(names => Promise.all(names.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});

// Only the page itself ("/") is handled: network first, the saved copy when offline.
// Everything else (your plan, the server's other calls, sign-in, any change you send) goes straight to the server, untouched.
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname !== '/') return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put('/', copy)); }
      return res;
    }).catch(() => caches.match('/').then(hit => hit || Response.error()))
  );
});
