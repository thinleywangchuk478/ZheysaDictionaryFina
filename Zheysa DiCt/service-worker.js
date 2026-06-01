/* ============================================================
   Dzongkha Honorific Dictionary — service-worker.js
   Strategy:
     • App shell (HTML/CSS/JS/fonts/icons) → Cache-first
     • Google Sheets CSV (dictionary data)  → Network-first,
       fall back to cached copy so the app works offline
   ============================================================ */

const CACHE_NAME      = "dzongkha-dict-v1";
const DATA_CACHE_NAME = "dzongkha-dict-data-v1";

/* ── Files to pre-cache on install ─────────────────────────── */
const APP_SHELL = [
  "/",
  "/index.html",
  "/style.css",
  "/app.js",
  "/manifest.json",
  "/ThinwangT_Joyig.ttf",
  "/Jomolhari.ttf",
  "/icons/icon-16.png",
  "/icons/icon-32.png",
  "/icons/icon-64.png",
  "/icons/icon-128.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-1024.png",
  "/icons/icon-mac.png",
  "/icons/icon.ico",
  /* Bootstrap Icons CDN (cached at runtime on first load) */
  "https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css",
  /* Google Fonts */
  "https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=DM+Sans:wght@300;400;500;600&display=swap"
];

/* ── Google Sheets CSV URL (must match app.js) ──────────────── */
const SHEET_URL =
  "https://docs.google.com/spreadsheets/d/e/" +
  "2PACX-1vRcJ7vn1GNZw2fIj7GEnNDDhcjqv2LMZtKvN-wT0cfLwsLAUDs1R_BMizZXm2UXmPK9JFZticYLZxvk" +
  "/pub?output=csv";

/* ── INSTALL — pre-cache the app shell ──────────────────────── */
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      /* addAll stops on first failure; use individual adds with
         silent fallback so a missing CDN asset doesn't break install */
      return Promise.allSettled(
        APP_SHELL.map(url =>
          cache.add(url).catch(err =>
            console.warn("[SW] Pre-cache failed for:", url, err)
          )
        )
      );
    }).then(() => self.skipWaiting())
  );
});

/* ── ACTIVATE — delete old caches ───────────────────────────── */
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k !== CACHE_NAME && k !== DATA_CACHE_NAME)
          .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

/* ── FETCH ──────────────────────────────────────────────────── */
self.addEventListener("fetch", event => {
  const { request } = event;
  const url = request.url;

  /* 1. Dictionary CSV — Network-first, fall back to cache
        This ensures fresh data when online but works offline too */
  if (url.includes("docs.google.com/spreadsheets")) {
    event.respondWith(networkFirstDataStrategy(request));
    return;
  }

  /* 2. Google Apps Script submissions — always network only
        (no caching of POST/contribution requests) */
  if (url.includes("script.google.com")) {
    event.respondWith(fetch(request).catch(() =>
      new Response(JSON.stringify({ error: "offline" }), {
        headers: { "Content-Type": "application/json" }
      })
    ));
    return;
  }

  /* 3. App shell and all other requests — Cache-first */
  event.respondWith(cacheFirstStrategy(request));
});

/* ── Strategy: Cache-first ──────────────────────────────────── */
async function cacheFirstStrategy(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok && request.method === "GET") {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    /* Return a minimal offline fallback for navigation requests */
    if (request.mode === "navigate") {
      const fallback = await caches.match("/index.html");
      if (fallback) return fallback;
    }
    return new Response("Offline — resource not cached yet.", {
      status: 503,
      headers: { "Content-Type": "text/plain" }
    });
  }
}

/* ── Strategy: Network-first (for CSV data) ─────────────────── */
async function networkFirstDataStrategy(request) {
  const cache = await caches.open(DATA_CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) {
      console.info("[SW] Serving cached dictionary data (offline).");
      return cached;
    }
    return new Response("", {
      status: 503,
      headers: { "Content-Type": "text/csv" }
    });
  }
}

/* ── MESSAGE: force update from app ─────────────────────────── */
self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});