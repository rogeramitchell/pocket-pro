const CACHE = "pocket-pro-94daaf2a42b3";
const PRECACHE = [
  "./content/bundle.json",
  "./css/app.css",
  "./index.html",
  "./js/app.js",
  "./js/clinical.js",
  "./js/handoff_qr.js",
  "./js/icons.js",
  "./js/report.js",
  "./js/storage.js",
  "./js/vendor/jsqr.js",
  "./js/vendor/qrcode.js",
  "./js/vitals.js",
  "./js/wakelock.js",
  "./manifest.webmanifest",
  "./media/apple-touch-icon.png",
  "./media/icon-192.png",
  "./media/icon-512.png",
  "./media/icon.svg",
  "./media/nosleep.mp4"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok && new URL(request.url).origin === self.location.origin) {
        const cache = await caches.open(CACHE);
        await cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      if (request.mode === "navigate") {
        const fallback = await caches.match("./index.html");
        if (fallback) return fallback;
      }
      throw error;
    }
  })());
});
