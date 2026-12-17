/* Service worker LKN Makro : ouverture hors ligne + affichage instantané.
   Stratégie « stale-while-revalidate » : on répond tout de suite avec la copie en cache,
   et on la met à jour en arrière-plan pour la prochaine ouverture.
   Changer CACHE (ex. "lkn-v4") force le renouvellement complet. */
var CACHE = "lkn-v4";
var LOCAL = [
  "./", "./index.html", "./app.css", "./themes.css", "./fonts.css", "./app.js", "./fb.js",
  "./manifest.webmanifest", "./logo.png", "./icon-192.png", "./icon-512.png", "./apple-touch-icon.png",
  "./fonts/oxanium-latin-wght-normal.woff2", "./fonts/inter-latin-wght-normal.woff2"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(LOCAL.map(function (u) { return c.add(u).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function swr(req, fallbackKey) {
  return caches.open(CACHE).then(function (c) {
    return c.match(req, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && (res.ok || res.type === "opaque")) c.put(req, res.clone());
        return res;
      }).catch(function () { return hit || (fallbackKey ? c.match(fallbackKey) : undefined); });
      return hit || net;
    });
  });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);

  /* Fichiers du site : copie en cache d'abord, rafraîchie en arrière-plan */
  if (url.origin === self.location.origin) {
    e.respondWith(swr(req, req.mode === "navigate" ? "./index.html" : null));
    return;
  }

  /* Firebase (modules ES, requêtes CORS) : même stratégie, mis en cache à la première connexion */
  if (url.hostname === "www.gstatic.com") {
    e.respondWith(swr(req));
  }
  /* Tout le reste (connexion Google, Firestore…) passe directement par le réseau */
});
