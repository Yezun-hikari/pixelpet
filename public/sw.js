// Offline support: the app shell is cached on first use.
// Pages (navigation, index.html, manifest, sw.js): network first and past the HTTP cache (GitHub Pages lets browsers
// keep index.html for 10 minutes: an old page would load the old bundle after a deploy); offline the cached copy.
// Other same-origin assets (hashed by Vite): cache first. Only successful responses are cached.
// Supabase and other foreign origins are never touched.
const CACHE = 'pixelpet-v12';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

function put(req, res) {
  if (!res || !res.ok || res.type === 'opaque') return;
  const copy = res.clone();
  caches.open(CACHE).then((c) => c.put(req, copy));
}

// Web Push: { title, body, tag } from the server (see README). Browsers want a notification for every push, so one is
// shown whatever arrives; its content is only ever used as text.
const TAGS = ['pixelpet', 'pixelpet-social'];
self.addEventListener('push', (e) => {
  let msg = null;
  try {
    msg = e.data && e.data.json();
  } catch {
    /* no JSON */
  }
  const text = (v, max, other) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : other);
  const file = (name) => new URL(name, self.registration.scope).href;
  const body = text(msg && msg.body, 200, 'Schau mal nach deinem Haustier!');
  const tag = msg && TAGS.includes(msg.tag) ? msg.tag : TAGS[0];
  const show = (renotify) =>
    self.registration.showNotification(text(msg && msg.title, 60, 'Pixelpet'), { body, tag, renotify, lang: 'de', icon: file('icon-192.png'), badge: file('badge-96.png') });
  // it replaces the one before it: with a sound, unless the open page has just said the same
  e.waitUntil(
    self.registration
      .getNotifications({ tag })
      .then((old) => !old.some((n) => n.body === body), () => true)
      .then(show),
  );
});

// The browser changed this device's address. Only a page has the session to tell the server: an open one does it now,
// otherwise the next start (online/push.ts).
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => list.forEach((c) => c.postMessage('pixelpet-push'))));
});

// Notifications come from here (Android shows no others): a tap opens the game
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.registration.scope) && 'focus' in c);
      return open ? open.focus() : self.clients.openWindow(self.registration.scope);
    }),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  const scope = new URL(self.registration.scope).pathname;
  if (req.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(scope)) return;
  const isPage = req.mode === 'navigate' || url.pathname === scope || url.pathname.endsWith('/index.html') || url.pathname.endsWith('.webmanifest') || url.pathname.endsWith('/sw.js');
  if (isPage) {
    e.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          put(req, res);
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match(self.registration.scope)).then((r) => r || Response.error())),
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          put(req, res);
          return res;
        }),
    ),
  );
});
