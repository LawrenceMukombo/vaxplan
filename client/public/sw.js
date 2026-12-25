/**
 * VaxPlan Service Worker
 * Enables offline-first functionality, PWA installability, and
 * Background Sync for the offline mutation outbox.
 *
 * Strategy:
 * - Static assets (JS, CSS, fonts, images): Cache-First (fast loads)
 * - Map tiles (OpenStreetMap / CartoDB): Cache-First with 500-tile LRU
 * - API calls (/api/*): Network-First with stale fallback
 * - Navigation (HTML): Network-First with offline fallback page
 * - 'sync' event (tag: outbox-flush): drain Dexie outbox via
 *   POST /api/sync/batch even when the page/PWA is closed.
 */

const CACHE_VERSION = "vaxplan-v10";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const TILES_CACHE = `${CACHE_VERSION}-tiles`;
const API_CACHE = `${CACHE_VERSION}-api`;

const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/manifest.json",
  "/offline.html",
  "/favicon.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png"
];
const TILE_HOSTS = ["tile.openstreetmap.org", "tile.openstreetmap.fr", "opentopomap.org", "server.arcgisonline.com", "basemaps.cartocdn.com", "ogc.worldpop.org"];
const MAX_TILE_CACHE_ENTRIES = 2500;

const OUTBOX_SYNC_TAG = "outbox-flush";
const OUTBOX_DB_NAME = "VaxPlanOfflineDB";
const OUTBOX_STORE = "outbox";
const CONFLICT_STORE = "conflictLog";
const SYNC_META_STORE = "syncMeta";
const OUTBOX_LEASE_KEY = "outbox-flush-lease";
const OUTBOX_LEASE_TTL_MS = 30_000;
const MAX_RETRIES = 5;
const BATCH_ENDPOINT = "/api/sync/batch";

// Reference the Workbox precache manifest token so vite-plugin-pwa
// (when configured with strategies: 'injectManifest') can swap in the
// real precache list. Safe no-op if not present.
// eslint-disable-next-line no-undef
const WB_MANIFEST = self.__WB_MANIFEST || [];

// ─── Install: pre-cache critical assets ─────────────────────────────────────
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      const manifestUrls = WB_MANIFEST.map((e) => (typeof e === "string" ? e : e.url)).filter(
        Boolean,
      );
      const allUrls = Array.from(new Set([...STATIC_ASSETS, ...manifestUrls]));

      // Resilient precache: individual asset failures won't abort SW installation
      await Promise.allSettled(
        allUrls.map(async (assetUrl) => {
          try {
            const response = await fetch(assetUrl, { cache: "reload" });
            if (response && (response.ok || response.type === "opaque")) {
              await cache.put(assetUrl, response);
            }
          } catch {
            /* ignore individual failure */
          }
        }),
      );

      // Immediately activate so the client gains full offline support without waiting
      await self.skipWaiting();

      // Notify any open clients that a new SW is waiting to activate.
      const clients = await self.clients.matchAll({ includeUncontrolled: true });
      clients.forEach((c) => c.postMessage({ type: "SW_INSTALLED", version: CACHE_VERSION }));
    })(),
  );
});

// ─── Activate: clean up old cache versions ──────────────────────────────────
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("vaxplan-") && !k.startsWith(CACHE_VERSION))
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
      const clients = await self.clients.matchAll();
      clients.forEach((c) => c.postMessage({ type: "SW_ACTIVATED", version: CACHE_VERSION }));
    })(),
  );
});

// Allow page to trigger immediate skipWaiting (e.g. "Reload to update" button).
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
  if (event.data && event.data.type === "TRIGGER_OUTBOX_FLUSH") {
    event.waitUntil(drainOutbox());
  }
});

// ─── Fetch: routing logic ───────────────────────────────────────────────────
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET") return;
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // Never intercept Vite dev tooling, HMR, internal modules, or source files
  if (
    url.pathname.startsWith("/@") ||
    url.pathname.startsWith("/src/") ||
    url.pathname.startsWith("/node_modules/") ||
    url.pathname.includes("vite-hmr") ||
    url.searchParams.has("import")
  ) {
    return;
  }

  if (TILE_HOSTS.some((h) => url.hostname.includes(h))) {
    event.respondWith(tileStrategy(event.request));
    return;
  }
  if (url.pathname.startsWith("/api/")) {
    // Per Task #38 spec, /api/* requests bypass the SW cache so the
    // app always sees fresh data and the outbox/Background-Sync flow
    // is the single source of truth for offline writes.
    return;
  }
  if (url.pathname.match(/\.(js|css|png|jpg|jpeg|svg|ico|woff2?|ttf|webp|webmanifest|json|map|ts|tsx|jsx)$/)) {
    event.respondWith(cacheFirst(event.request, STATIC_CACHE));
    return;
  }

  // Only route explicit HTML page navigations through navigationStrategy
  if (event.request.mode === "navigate" || (event.request.headers.get("accept") && event.request.headers.get("accept").includes("text/html"))) {
    event.respondWith(navigationStrategy(event.request));
    return;
  }
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = (await cache.match(request)) || (await cache.match(request, { ignoreSearch: true }));
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const fallback = await cache.match(request, { ignoreSearch: true });
    return fallback || cached || new Response("", { status: 408 });
  }
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response(
      JSON.stringify({ error: "offline", message: "No network connection" }),
      { status: 503, headers: { "Content-Type": "application/json" } },
    );
  }
}

async function navigationStrategy(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const contentType = response.headers.get("content-type") || "";
      // Only cache genuine HTML documents as index.html / root
      if (contentType.includes("text/html")) {
        const cache = await caches.open(STATIC_CACHE);
        await cache.put(request, response.clone());
        await cache.put("/index.html", response.clone());
        await cache.put("/", response.clone());
      }
    }
    return response;
  } catch {
    const cache = await caches.open(STATIC_CACHE);
    const cached =
      (await cache.match(request, { ignoreSearch: true })) ||
      (await cache.match("/index.html")) ||
      (await cache.match("/")) ||
      (await cache.match("/offline.html"));
    return (
      cached ||
      new Response("<!DOCTYPE html><html><head><title>VaxPlan</title></head><body>VaxPlan is loading offline...</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      })
    );
  }
}

async function tileStrategy(request) {
  const cache = await caches.open(TILES_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const keys = await cache.keys();
      if (keys.length >= MAX_TILE_CACHE_ENTRIES) {
        await cache.delete(keys[0]);
      }
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return new Response("", { status: 503 });
  }
}

// ─── Background Sync: flush the offline outbox ───────────────────────────────
self.addEventListener("sync", (event) => {
  if (event.tag === OUTBOX_SYNC_TAG) {
    event.waitUntil(drainOutbox());
  }
});

async function notifyClients(type, payload = {}) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true });
  clients.forEach((c) => c.postMessage({ type, ...payload }));
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OUTBOX_DB_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function readAllOutbox(db) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(OUTBOX_STORE, "readonly");
      const store = tx.objectStore(OUTBOX_STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    } catch (e) {
      resolve([]);
    }
  });
}

async function acquireWorkerOutboxLease(db) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SYNC_META_STORE, "readwrite");
      const store = tx.objectStore(SYNC_META_STORE);
      const getReq = store.get(OUTBOX_LEASE_KEY);
      getReq.onsuccess = () => {
        const now = Date.now();
        const current = getReq.result?.value;
        let expiresAt = 0;
        if (typeof current === "string" && current) {
          try {
            const parsed = JSON.parse(current);
            expiresAt = Number(parsed?.expiresAt) || 0;
          } catch {
            // Backward compatibility with legacy "sw:<timestamp>" format
            expiresAt = Number(current.split(":")[1]) || 0;
          }
        }
        if (current && expiresAt > now) {
          resolve(false);
          return;
        }
        const leaseVal = JSON.stringify({
          ownerId: "sw",
          expiresAt: now + OUTBOX_LEASE_TTL_MS,
        });
        store.put({ key: OUTBOX_LEASE_KEY, value: leaseVal });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      };
      getReq.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function releaseWorkerOutboxLease(db) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SYNC_META_STORE, "readwrite");
      const store = tx.objectStore(SYNC_META_STORE);
      store.delete(OUTBOX_LEASE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function drainOutbox() {
  let db;
  try {
    db = await openDatabase();
  } catch {
    return;
  }
  const hasLease = await acquireWorkerOutboxLease(db);
  if (!hasLease) {
    db.close();
    return;
  }
  try {
    const items = await readAllOutbox(db);
    const pending = items.filter((i) => i.retries < MAX_RETRIES);
    if (pending.length === 0) return;

    await notifyClients("OUTBOX_SYNC_STARTED", { count: pending.length });

    const payload = {
      mutations: pending.map((item) => ({
        id: item.id,
        tenantId: item.tenantId,
        entityType: item.entityType,
        method: item.method,
        url: item.url,
        body: typeof item.body === "string" ? item.body : (item.body != null ? JSON.stringify(item.body) : undefined),
        localId: item.localId,
        serverId: item.serverId,
        retries: item.retries || 0,
      })),
    };

    const res = await fetch(BATCH_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      await notifyClients("OUTBOX_SYNC_FINISHED", { status: res.status, error: true });
      return;
    }

    const data = await res.json();
    const results = data.results || [];

    const tx = db.transaction([OUTBOX_STORE, CONFLICT_STORE], "readwrite");
    const outboxStore = tx.objectStore(OUTBOX_STORE);
    const conflictStore = tx.objectStore(CONFLICT_STORE);

    for (const r of results) {
      const targetId = r.outboxId ?? r.id;
      if (r.success) {
        outboxStore.delete(targetId);
      } else {
        const item = pending.find((i) => i.id === targetId);
        if (item) {
          item.retries += 1;
          item.lastError = r.error;
          if (item.retries >= MAX_RETRIES) {
            conflictStore.put({
              tenantId: item.tenantId,
              entityType: item.entityType,
              entityId: item.localId || String(item.id),
              localId: item.localId,
              attemptedPayload: JSON.stringify({
                method: item.method,
                url: item.url,
                body: item.body,
              }),
              clientValue: item.body || "",
              serverValue: JSON.stringify({ error: r.error }),
              resolved: false,
              createdAt: Date.now(),
            });
          }
          outboxStore.put(item);
        }
      }
    }

    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = reject;
    });

    await notifyClients("OUTBOX_SYNC_FINISHED", { results });
  } catch (err) {
    await notifyClients("OUTBOX_SYNC_FINISHED", { error: true, message: err.message });
  } finally {
    await releaseWorkerOutboxLease(db);
    db.close();
  }
}
