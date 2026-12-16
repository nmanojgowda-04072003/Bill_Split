// Minimal service worker so browsers will install TripSplit. It deliberately caches nothing:
// every request goes to the network, so you never see an old version or stale balances.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><body style='background:#000;color:#fff;font:16px system-ui;display:grid;place-items:center;height:100vh;margin:0'><p>You're offline. Reconnect and reload TripSplit.</p>",
    { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});
