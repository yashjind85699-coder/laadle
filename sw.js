/* Nerd service worker: app shell cached, vacancy feed always fresh when online. */
var CACHE = "laadle-v6";
var SHELL = [
  "./", "index.html", "styles.css", "data.js", "app.js", "manifest.json",
  "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png",
  "icons/icon-512.png", "icons/icon-maskable-512.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(SHELL).catch(function () {});
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);

  // Vacancy feed: network first, fall back to the last good copy.
  if (url.pathname.endsWith("jobs.json") || url.pathname.endsWith("updates.json")) {
    e.respondWith(fetch(req).then(function (r) {
      var copy = r.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
      return r;
    }).catch(function () { return caches.match(req); }));
    return;
  }

  // Everything else: serve from cache, refresh in the background.
  e.respondWith(caches.match(req).then(function (hit) {
    var net = fetch(req).then(function (r) {
      if (r && r.ok) {
        var copy = r.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return r;
    }).catch(function () { return hit; });
    return hit || net;
  }));
});
