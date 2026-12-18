/*
 * Clergy Ledger service worker (spec §8, §14).
 *
 * Privacy rule: no private financial data is ever cached. The cache holds only
 * a public, static allowlist: the offline page, the icons and the manifest.
 * Everything else (pages, Server Actions, /api, auth, reports, exports) goes
 * to the network untouched: this worker never calls respondWith for them.
 * A page navigation that fails (offline) gets the static offline page.
 */
const CACHE = "clergy-ledger-static-v1";
const ALLOWLIST = [
  "/offline.html",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ALLOWLIST)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Full page loads: always the network; the offline page only when it fails.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("/offline.html")));
    return;
  }
  // Allowlisted public static files: cache first.
  if (ALLOWLIST.includes(url.pathname)) {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request)));
  }
  // Anything else: not handled here (straight to the network, never cached).
});
