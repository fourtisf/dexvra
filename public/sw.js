/* Minimal service worker: cache-first for static assets, network-first with
 * cache fallback for pages and the tokens API — keeps the watchlist readable
 * offline with the last-seen data.
 *
 * IMPORTANT: never intercept Next.js build output (/_next/). Those files are
 * content-hashed and immutable; letting the SW cache them risks serving a
 * stale chunk after a redeploy → ChunkLoadError / blank "client-side
 * exception" page. We hand /_next/ straight to the network/browser cache. */
// v3: v2 held DexVote's API answers (see the /dexvote/ rule below); a new name
// makes `activate` delete that cache on every visitor's device.
const CACHE = "app-cache-v3";
const PRECACHE = ["/manifest.webmanifest", "/icons/icon.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;

  // Never touch Next.js build chunks — let the browser fetch them directly.
  if (url.pathname.startsWith("/_next/")) return;

  // Never touch DexVote (/dexvote/...: its app, its API, its live stream). Its
  // API lives at /dexvote/api/, which is NOT "/api/", so it fell into the
  // cache-FIRST branch below: the first /dexvote/api/leaderboard a browser ever
  // saw was served for ever ("1 token" on the site while the channel pinned 13),
  // and only a hard refresh, which bypasses a service worker, showed the truth.
  if (url.pathname === "/dexvote" || url.pathname.startsWith("/dexvote/")) return;

  const networkFirst = url.pathname.startsWith("/api/") || e.request.mode === "navigate";
  if (networkFirst) {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, clone));
          }
          return res;
        })
        .catch(() => caches.match(e.request).then((hit) => hit || caches.match("/")))
    );
    return;
  }

  e.respondWith(
    caches.match(e.request).then(
      (hit) =>
        hit ||
        fetch(e.request).then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, clone));
          }
          return res;
        })
    )
  );
});
