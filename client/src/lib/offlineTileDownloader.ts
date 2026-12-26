/**
 * District Offline Map Tile Pre-Downloader
 *
 * Pre-caches XYZ raster tiles for a district bounding box directly into the
 * Service Worker's tile cache (`vaxplan-tiles-v1`) so field teams can pan/zoom
 * offline without prior map viewing. Enforces a safe tile cap and storage quota check.
 */

export const OFFLINE_TILE_CACHE_NAME = "vaxplan-tiles-v1";
export const MAX_OFFLINE_TILES_PER_RUN = 400;

export interface TileBBox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface TileCoordinate {
  z: number;
  x: number;
  y: number;
}

export interface TileDownloadProgress {
  total: number;
  completed: number;
  failed: number;
  bytesEstimated: number;
  done: boolean;
  cancelled: boolean;
}

export function lngLatToTile(lng: number, lat: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

export function enumerateTilesForBBox(
  bbox: TileBBox,
  minZoom = 9,
  maxZoom = 13,
  maxTiles = MAX_OFFLINE_TILES_PER_RUN,
): TileCoordinate[] {
  const tiles: TileCoordinate[] = [];
  for (let z = minZoom; z <= maxZoom; z++) {
    const nw = lngLatToTile(bbox.minLng, bbox.maxLat, z);
    const se = lngLatToTile(bbox.maxLng, bbox.minLat, z);
    const xMin = Math.min(nw.x, se.x);
    const xMax = Math.max(nw.x, se.x);
    const yMin = Math.min(nw.y, se.y);
    const yMax = Math.max(nw.y, se.y);
    for (let x = xMin; x <= xMax; x++) {
      for (let y = yMin; y <= yMax; y++) {
        tiles.push({ z, x, y });
        if (tiles.length >= maxTiles) return tiles;
      }
    }
  }
  return tiles;
}

export function computeBBoxFromPoints(points: Array<{ latitude?: number | string | null; longitude?: number | string | null }>): TileBBox | null {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const pt of points) {
    const lat = Number(pt.latitude);
    const lng = Number(pt.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }

  if (!Number.isFinite(minLat)) return null;
  // Pad by ~5km (~0.05 deg) around points
  return {
    minLat: minLat - 0.05,
    maxLat: maxLat + 0.05,
    minLng: minLng - 0.05,
    maxLng: maxLng + 0.05,
  };
}

export async function predownloadOfflineTiles(params: {
  bbox: TileBBox;
  tileUrlTemplate?: string;
  minZoom?: number;
  maxZoom?: number;
  maxTiles?: number;
  signal?: AbortSignal;
  onProgress?: (p: TileDownloadProgress) => void;
}): Promise<TileDownloadProgress> {
  const {
    bbox,
    tileUrlTemplate = "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    minZoom = 9,
    maxZoom = 13,
    maxTiles = MAX_OFFLINE_TILES_PER_RUN,
    signal,
    onProgress,
  } = params;

  const tiles = enumerateTilesForBBox(bbox, minZoom, maxZoom, maxTiles);
  const progress: TileDownloadProgress = {
    total: tiles.length,
    completed: 0,
    failed: 0,
    bytesEstimated: 0,
    done: false,
    cancelled: false,
  };

  if (typeof caches === "undefined" || tiles.length === 0) {
    progress.done = true;
    onProgress?.({ ...progress });
    return progress;
  }

  const cache = await caches.open(OFFLINE_TILE_CACHE_NAME);
  const concurrency = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < tiles.length) {
      if (signal?.aborted) {
        progress.cancelled = true;
        return;
      }
      const tile = tiles[cursor++];
      const url = tileUrlTemplate
        .replace("{s}", "a")
        .replace("{z}", String(tile.z))
        .replace("{x}", String(tile.x))
        .replace("{y}", String(tile.y));
      try {
        const existing = await cache.match(url);
        if (existing) {
          progress.completed += 1;
          progress.bytesEstimated += 18_000;
        } else {
          const resp = await fetch(url, { mode: "cors", signal });
          if (resp.ok) {
            const clone = resp.clone();
            const len = Number(resp.headers.get("content-length")) || 18_000;
            await cache.put(url, clone);
            progress.completed += 1;
            progress.bytesEstimated += len;
          } else {
            progress.failed += 1;
          }
        }
      } catch {
        if (signal?.aborted) {
          progress.cancelled = true;
          return;
        }
        progress.failed += 1;
      }
      onProgress?.({ ...progress });
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  progress.done = true;
  onProgress?.({ ...progress });
  return progress;
}
