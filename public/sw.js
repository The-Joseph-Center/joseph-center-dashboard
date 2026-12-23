// Service worker for the installable dashboard.
//
// Deliberately small. It exists so phones offer "Install" and so the app shell
// opens quickly; it is not an offline mode — every figure on the dashboard is
// live data behind a sign-in, and a stale copy of it would be worse than none.
//
// What it touches:
//   - /assets/*  Vite's hashed bundles. A file name changes whenever its
//                contents do, so a cached copy can never be out of date.
//   - page loads Network first, so a deploy shows up on the next open. Only
//                when the network fails does it fall back to the last shell.
// What it never touches: Netlify Functions, Okta, anything on another origin,
// and anything that is not a GET. Those go straight to the network as if this
// file did not exist — no tokens or API responses are ever stored here.

const CACHE = 'jc-dashboard-v1';

// Store the latest shell. When it differs from the one already kept, a deploy
// has happened: drop cached bundles the new shell no longer names, so old
// builds do not pile up on staff phones. (A lazily loaded chunk dropped here
// is simply fetched again the next time it is needed.)
async function keepShell(res) {
  const cache = await caches.open(CACHE);
  const html = await res.clone().text();
  const old = await cache.match('/');
  const changed = !old || (await old.text()) !== html;
  await cache.put('/', res);
  if (!changed) return;
  const named = new Set(html.match(/\/assets\/[^"'\s)]+/g) || []);
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.startsWith('/assets/') && !named.has(path)) await cache.delete(req);
  }
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/.netlify/')) return;

  if (req.mode === 'navigate') {
    // The Okta callback carries a one-time code in its query string; let it
    // through untouched, and never keep it.
    if (url.pathname.startsWith('/login/callback')) return;
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) event.waitUntil(keepShell(res.clone()));
          return res;
        })
        .catch(() => caches.match('/').then((hit) => hit || Response.error())),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});
