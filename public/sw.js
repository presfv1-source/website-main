// Service worker — cache version is replaced at build time by scripts/build-sw.mjs
// so every deploy busts old caches automatically.
// Strategy:
//   - NEVER cache /app/, /api/, /login, /signup (always go to network).
//   - Navigations: network-first with /offline.html fallback.
//   - Static GETs (images, fonts, css, js): stale-while-revalidate.
const CACHE_VERSION = "leadhandler-mrl3rrqf-8fce7c7a";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;
const OFFLINE_URL = "/offline.html";
const SHELL_ASSETS = [OFFLINE_URL];

function isPrivatePath(pathname) {
  return (
    pathname.startsWith("/app/") ||
    pathname === "/app" ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup")
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== STATIC_CACHE && k !== RUNTIME_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache or short-circuit private surfaces — always network.
  if (isPrivatePath(url.pathname)) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => res)
        .catch(() =>
          caches
            .match(OFFLINE_URL)
            .then((r) => r || new Response("Offline", { status: 503 }))
        )
    );
    return;
  }

  // Static assets — stale-while-revalidate.
  const dest = req.destination;
  if (
    dest === "style" ||
    dest === "script" ||
    dest === "font" ||
    dest === "image"
  ) {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && res.status === 200 && res.type === "basic") {
              cache.put(req, res.clone());
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
  }
});
