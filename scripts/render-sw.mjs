/** Build the production service worker. The Vite plugin fills the precache list. */

export function renderServiceWorker(precache, cacheName) {
  const files = Array.isArray(precache) ? precache : [];
  const cache = String(cacheName || "wesendrift-v1");
  return `/* WesenDrift offline cache. Static hashed files are cache-first. */
const CACHE = ${JSON.stringify(cache)};
const PRECACHE = ${JSON.stringify(files)};

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.all(PRECACHE.map((url) => cache.add(url).catch(() => undefined)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

function immutable(url) {
  return (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/models/") ||
    /\\.(?:woff2?|css|js|svg|png|jpe?g|webp|json|webmanifest)$/.test(url.pathname)
  );
}

async function put(cache, request, response) {
  try {
    await cache.put(request, response);
  } catch {
    return undefined;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  const refresh = fetch(request)
    .then((response) => {
      if (response && response.ok) put(cache, request, response.clone());
      return response;
    })
    .catch(() => undefined);
  if (hit) return hit;
  const response = await refresh;
  if (response) return response;
  throw new Error("offline miss");
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) put(cache, request, response.clone());
    return response;
  } catch (error) {
    const hit = await cache.match(request);
    if (hit) return hit;
    if (request.mode === "navigate") {
      const home = await cache.match("/");
      if (home) return home;
    }
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(immutable(url) ? cacheFirst(request) : networkFirst(request));
});
`;
}
