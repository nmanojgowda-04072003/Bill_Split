// Keeps the app files on the device so it opens fast. Only /assets/ is stored: those names change
// with every release, so they can never be out of date. Pages and data always come from the network.
const ASSETS = "tripsplit-assets-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method === "GET" && url.origin === self.location.origin && url.pathname.startsWith("/assets/")) {
    event.respondWith(caches.open(ASSETS).then(async cache => {
      const hit = await cache.match(event.request);
      if (hit) return hit;
      const response = await fetch(event.request);
      // a missing file is answered with the home page, which must not be stored as a script
      if (response.ok && !(response.headers.get("content-type") || "").includes("text/html")) {
        await cache.put(event.request, response.clone());
        const keys = await cache.keys();
        await Promise.all(keys.slice(0, Math.max(0, keys.length - 60)).map(key => cache.delete(key)));
      }
      return response;
    }));
    return;
  }
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><body style='background:#000;color:#fff;font:16px system-ui;display:grid;place-items:center;height:100vh;margin:0'><p>You're offline. Reconnect and reload TripSplit.</p>",
    { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});
