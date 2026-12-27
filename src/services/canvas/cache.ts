/**
 * Persistent Canvas caches backed by the app's MMKV store.
 *
 * Convx keeps provider results in memory for 24 hours and separately remembers
 * artwork that actually played (`CanvasArtworkPlaybackCache`). We keep both,
 * but persist them so a cold start does not re-query Apple/Tidal.
 */

import { getItem, setItem, storage, STORES } from '../../utils/storage';

export const CANVAS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const CANVAS_PROVEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const CANVAS_NEGATIVE_TTL_MS = 6 * 60 * 60 * 1000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export function readCanvasCache<T>(key: string): T | undefined {
  try {
    const entry = getItem<CacheEntry<T>>(STORES.CANVAS, `cache:${key}`);
    if (!entry || entry.expiresAt <= Date.now()) return undefined;
    return entry.value;
  } catch {
    return undefined;
  }
}

export function writeCanvasCache<T>(
  key: string,
  value: T,
  ttlMs: number = CANVAS_CACHE_TTL_MS,
): void {
  try {
    setItem(STORES.CANVAS, `cache:${key}`, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  } catch {
    // Caching is best-effort; a storage failure must not break playback.
  }
}

export function readProvenCanvas<T>(key: string): T | undefined {
  try {
    const entry = getItem<CacheEntry<T>>(STORES.CANVAS, `proven:${key}`);
    if (!entry || entry.expiresAt <= Date.now()) return undefined;
    return entry.value;
  } catch {
    return undefined;
  }
}

export function writeProvenCanvas<T>(key: string, value: T): void {
  try {
    setItem(STORES.CANVAS, `proven:${key}`, {
      value,
      expiresAt: Date.now() + CANVAS_PROVEN_TTL_MS,
    });
  } catch {
    // Best-effort.
  }
}

/** Clears every cached provider result. Used by Settings > Canvas. */
export function clearCanvasCaches(): void {
  // MMKV has no prefix delete; the canvas store only contains these entries.
  const keys: string[] = storage.getAllKeys?.() ?? [];
  for (const key of keys) {
    if (key.startsWith(`${STORES.CANVAS}:`)) storage.remove(key);
  }
}
