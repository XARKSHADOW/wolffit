/* =====================================================================
   WolfFit service worker
   ---------------------------------------------------------------------
   Strategy: CACHE-FIRST for the app's own files.
   - On install, every file in APP_FILES is downloaded into a cache
     named after VERSION.
   - Every request is answered from that cache first, so the app opens
     with no network at all (airplane mode, server stopped, etc.).

   HOW TO PUSH AN UPDATE (without touching your data):
   1. Change your app files.
   2. Bump VERSION below (e.g. "wolffit-v1.0.1"). Also bump APP_VERSION
      in app.js so the Settings screen shows the same number.
   3. Upload the files. Next time the app opens online, the browser sees
      sw.js changed, downloads the new files into a NEW cache, and the
      app shows an "Update ready" bar. Tap it to switch.
   Your workouts/habits live in IndexedDB, which this file never touches,
   so updates cannot wipe them.
   ===================================================================== */

const VERSION = "wolffit-v4.0.0";

// Every file the app needs to run offline. Add new files here.
const APP_FILES = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./maskable-192.png",
  "./maskable-512.png",
  "./apple-touch-icon.png"
];

// INSTALL: download all app files into the new versioned cache.
// cache: "reload" skips the browser's HTTP cache so we never store a stale copy.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) =>
      cache.addAll(APP_FILES.map((url) => new Request(url, { cache: "reload" })))
    )
  );
  // NOTE: no skipWaiting() here on purpose. The new version waits until
  // you tap "Update" so it never swaps code under an active workout.
});

// ACTIVATE: delete caches from older versions (app files only, never data).
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// FETCH: cache first, then network. Only handles GET requests to our own origin.
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).catch(() => {
        // Offline and not cached: for page navigations fall back to the app shell.
        if (req.mode === "navigate") return caches.match("./index.html");
        return Response.error();
      });
    })
  );
});

// MESSAGES from the page:
//  - "SKIP_WAITING": user tapped "Update" -> activate the new version now.
//  - "GET_VERSION": Settings screen asks which cache version is running.
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
  if (event.data === "GET_VERSION" && event.ports[0]) event.ports[0].postMessage(VERSION);
});
