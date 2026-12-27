/**
 * Shared helpers for the Canvas providers.
 *
 * Ported from cosmictaserdev-creator/Convx (GPL-3.0), primarily
 * `canvas/AppleMusicCanvasProvider.kt` and `canvas/TidalCanvasProvider.kt`.
 */

const ARTIST_DELIMITERS =
  /(?:\s*,\s*|\s*&\s*|\s+×\s+|\s+x\s+|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b)/i;
const WHITESPACE = /\s+/g;

export function normalizeWhitespace(value: string): string {
  return value.replace(WHITESPACE, ' ').trim();
}

/** Splits a credit string into normalised artist names ("A feat. B" -> ["a", "b"]). */
export function normalizeArtistNames(value: string): string[] {
  return value
    .split(ARTIST_DELIMITERS)
    .map(part => normalizeWhitespace(part).toLowerCase())
    .filter(Boolean);
}

/** Loose artist match used by both providers: any requested artist overlaps any returned one. */
export function artistsMatch(requested: string, returned: string): boolean {
  const requestedList = normalizeArtistNames(requested);
  const returnedList = normalizeArtistNames(returned);
  return requestedList.some(req =>
    returnedList.some(res => res.includes(req) || req.includes(res)),
  );
}

/**
 * Apple/Tidal storefront from the device locale. React Native exposes no
 * native country API without another dependency, so fall back to "us".
 */
export function getStorefront(): string {
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale;
    const region = locale.match(/-([A-Za-z]{2})(?:-|$)/)?.[1];
    if (region) return region.toLowerCase();
  } catch {
    // Intl is unavailable on some older Hermes builds.
  }
  return 'us';
}

export function getCountryCode(): string {
  return getStorefront().toUpperCase();
}

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Decodes a base64url segment without Buffer/atob so it works on every
 * Hermes build. JWT payloads we read are ASCII JSON.
 */
export function decodeBase64Url(segment: string): string {
  const input = segment.replace(/-/g, '+').replace(/_/g, '/');
  let output = '';
  let buffer = 0;
  let bits = 0;
  for (const char of input) {
    if (char === '=') break;
    const value = BASE64_ALPHABET.indexOf(char);
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output += String.fromCharCode((buffer >> bits) & 0xff);
    }
  }
  return output;
}

export function jwtExpiryEpochSeconds(token: string): number | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const parsed = JSON.parse(decodeBase64Url(payload)) as { exp?: unknown };
    return typeof parsed.exp === 'number' ? parsed.exp : null;
  } catch {
    return null;
  }
}

export function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 25_000,
  signal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', abort);
  }
  return fetch(url, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  });
}

const inFlight = new Map<string, Promise<unknown>>();

/** Coalesces concurrent identical lookups into one request. */
export function dedupe<T>(key: string, task: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key);
  if (existing) return existing as Promise<T>;
  const promise = task().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.message.includes('aborted'))
  );
}
