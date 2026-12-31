/* Nerd service worker: the app shell is cached, the data files are always fresh. */
var CACHE = "articletrail-v78";
var SHELL = [
  "./", "index.html", "fonts/inter-latin-wght-normal.woff2",
  "fonts/inter-latin-ext-wght-normal.woff2",
  "fonts/source-serif-4-latin-wght-normal.woff2",
  "styles.css",
  "learn.js",
  "compliance.js", "data.js", "app.js", "manifest.json",
  "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png",
  "icons/icon-512.png", "icons/icon-maskable-512.png", "assets/bg-dark.png",
  "assets/logos/aditya-birla-finance.webp",
  "assets/logos/airtel.webp",
  "assets/logos/avery-dennison.webp",
  "assets/logos/barclays.webp",
  "assets/logos/bdo.webp",
  "assets/logos/blinkit.webp",
  "assets/logos/cardekho.webp",
  "assets/logos/cars24.webp",
  "assets/logos/citi.webp",
  "assets/logos/consilio.webp",
  "assets/logos/dabur.webp",
  "assets/logos/dbs.webp",
  "assets/logos/deloitte.webp",
  "assets/logos/ey.webp",
  "assets/logos/fti.webp",
  "assets/logos/grant-thornton.webp",
  "assets/logos/hsbc.webp",
  "assets/logos/ht.webp",
  "assets/logos/indigo.webp",
  "assets/logos/ipv.webp",
  "assets/logos/kpmg.webp",
  "assets/logos/lenskart.webp",
  "assets/logos/microsoft.webp",
  "assets/logos/mizuho.webp",
  "assets/logos/paytm.webp",
  "assets/logos/payu.webp",
  "assets/logos/pepsico.webp",
  "assets/logos/pwc.webp",
  "assets/logos/reckitt.webp",
  "assets/logos/reliance-met.webp",
  "assets/logos/schneider.webp",
  "assets/logos/signify.webp",
  "assets/logos/tata-1mg.webp",
  "assets/logos/urban-company.webp",
  "assets/logos/world-bank.webp",

  "data/companies-forms.json", "data/income-tax-forms.json"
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
  /* Other sites (Google sign-in, Gmail, Calendar) pass straight through. Nothing from them is ever cached. */
  if (url.origin !== self.location.origin) return;

  /* Data files: network first, fall back to the last good copy. */
  if (url.pathname.endsWith("jobs.json") || url.pathname.endsWith("updates.json")) {
    e.respondWith(fetch(req).then(function (r) {
      var copy = r.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
      return r;
    }).catch(function () { return caches.match(req); }));
    return;
  }

  /* Shell: cache first, refresh in the background. */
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
