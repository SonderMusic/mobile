/**
 * Detects whether a remote image (a station favicon, typically) is animated.
 *
 * The probe fetches only the head of the file and parses it locally, then
 * caches the answer in the Canvas MMKV namespace so a cold start does not touch
 * the network again. Results are stored alongside Canvas lookups, which means
 * Settings > Canvas > clear cache also resets them.
 */

import { readCanvasCache, writeCanvasCache } from './canvas/cache';
import {
  animatedImageFormatFromBytes,
  AnimatedImageFormat,
} from '../utils/animated-image';

const PROBE_BYTES = 128 * 1024;
const PROBE_TIMEOUT_MS = 8000;
const ANIMATED_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const STATIC_TTL_MS = 24 * 60 * 60 * 1000;

/** Cached probes distinguish "known still" from "never probed". */
type CachedProbe = AnimatedImageFormat | 'static';

function cacheKey(url: string): string {
  return `favicon-animation:${url}`;
}

/**
 * Reads a previous probe. Returns undefined when the URL has never been
 * checked, which is different from a null result (checked, not animated).
 */
export function readCachedFaviconAnimation(
  url: string,
): AnimatedImageFormat | null | undefined {
  const cached = readCanvasCache<CachedProbe>(cacheKey(url));
  if (cached === undefined) return undefined;
  return cached === 'static' ? null : cached;
}

/** Remembers a URL that failed to render so we stop retrying it this session. */
export function rememberFaviconAnimation(
  url: string,
  format: AnimatedImageFormat | null,
): void {
  writeCanvasCache(
    cacheKey(url),
    format ?? 'static',
    format ? ANIMATED_TTL_MS : STATIC_TTL_MS,
  );
}

async function readProbeBytes(
  url: string,
  signal?: AbortSignal,
): Promise<Uint8Array | null> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  const timeout = setTimeout(abort, PROBE_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      headers: { Range: `bytes=0-${PROBE_BYTES - 1}` },
      signal: controller.signal,
    });
    if (!response.ok) return null;

    const buffer = await response.arrayBuffer();
    return new Uint8Array(buffer.slice(0, PROBE_BYTES));
  } catch {
    // Offline, blocked, or aborted: leave the URL unprobed so it can retry.
    return null;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

/**
 * Probes `url` for animation, resolving to null for still images and for
 * anything that could not be fetched.
 */
export async function detectAnimatedFavicon(
  url: string,
  signal?: AbortSignal,
): Promise<AnimatedImageFormat | null> {
  const cached = readCachedFaviconAnimation(url);
  if (cached !== undefined) return cached;

  const bytes = await readProbeBytes(url, signal);
  if (!bytes) return null;

  const format = animatedImageFormatFromBytes(bytes);
  rememberFaviconAnimation(url, format);
  return format;
}
