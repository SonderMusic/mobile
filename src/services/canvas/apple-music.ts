/**
 * Apple Music motion-artwork ("Canvas") provider.
 *
 * Ported from cosmictaserdev-creator/Convx (GPL-3.0),
 * `canvas/src/main/kotlin/com/convx/music/applecanvas/AppleMusicCanvasProvider.kt`.
 * Convx is itself based on an open-source (GPL-3.0) Apple Music-style player.
 *
 * The provider searches the Apple Music web catalog, then reads the
 * `editorialVideo` assets Apple ships for albums and music videos. Results are
 * cached for 24 hours.
 */

import { CanvasArtwork } from './types';
import {
  CANVAS_CACHE_TTL_MS,
  CANVAS_NEGATIVE_TTL_MS,
  readCanvasCache,
  writeCanvasCache,
} from './cache';
import {
  artistsMatch,
  decodeBase64Url,
  dedupe,
  fetchWithTimeout,
  getStorefront,
  isAbortError,
  jwtExpiryEpochSeconds,
} from './util';

const AMP_BASE_URL = 'https://amp-api.music.apple.com';
const WEB_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

// Seed token only; getToken refreshes it before expiry.
const APPLE_MUSIC_SEED_TOKEN =
  'eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCIsImtpZCI6IldlYlBsYXlLaWQifQ' +
  '.eyJpc3MiOiJBTVBXZWJQbGF5IiwiaWF0IjoxNzc0NDU2MzgyLCJleHAiOjE3ODE3' +
  'MTM5ODIsInJvb3RfaHR0cHNfb3JpZ2luIjpbImFwcGxlLmNvbSJdfQ' +
  '.4n8qYF4qa18sL1E0G9A3qX35cD8wQ-IJcS9Bh8ZT8JV_yLBtVq46B-9-2ZS3EvWHuw3yK9BYFYAhAdTaDm38vQ';

const TOKEN_CACHE_KEY = 'apple-token';
const JWT_PATTERN =
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
const BUNDLE_PATTERN = /<script[^>]+src="(\/assets\/index~[^"]*\.js)"/;

const EDITORIAL_VIDEO_KEYS = [
  'motionDetailRaw',
  'motionDetailSquare',
  'motionDetailTall',
  'motionDetailStatic',
];

const EDITION_WORDS = [
  'deluxe',
  'expanded',
  'remastered',
  'remix',
  'version',
  'edit',
  'mix',
  'bonus',
];

interface TokenCacheEntry {
  token: string;
  exp: number;
}

interface AuthorizedResponse {
  status: number;
  body: unknown;
}

let cachedToken = APPLE_MUSIC_SEED_TOKEN;
let cachedTokenExp = jwtExpiryEpochSeconds(APPLE_MUSIC_SEED_TOKEN) ?? 0;
let tokenRefresh: Promise<string> | null = null;

function isWebPlayToken(token: string): boolean {
  try {
    const header = token.split('.')[0];
    return header ? decodeBase64Url(header).includes('WebPlayKid') : false;
  } catch {
    return false;
  }
}

function readPersistedToken(): TokenCacheEntry | null {
  return readCanvasCache<TokenCacheEntry>(TOKEN_CACHE_KEY) ?? null;
}

async function refreshToken(): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);

  try {
    const browse = await fetchWithTimeout('https://music.apple.com/us/browse', {
      headers: { 'User-Agent': WEB_USER_AGENT },
    });
    if (!browse.ok) return cachedToken;
    const html = await browse.text();

    // The bundle hash changes between deploys, so find its current path.
    const bundlePath = BUNDLE_PATTERN.exec(html)?.[1];
    if (!bundlePath) return cachedToken;

    const bundle = await fetchWithTimeout(
      `https://music.apple.com${bundlePath}`,
      { headers: { 'User-Agent': WEB_USER_AGENT } },
    );
    if (!bundle.ok) return cachedToken;
    const bundleJs = await bundle.text();

    for (const match of bundleJs.match(JWT_PATTERN) ?? []) {
      if (!isWebPlayToken(match)) continue;
      const exp = jwtExpiryEpochSeconds(match);
      if (exp && exp > nowSec) {
        cachedToken = match;
        cachedTokenExp = exp;
        writeCanvasCache(
          TOKEN_CACHE_KEY,
          { token: match, exp },
          Math.max(60_000, (exp - nowSec) * 1000),
        );
        return cachedToken;
      }
    }
  } catch (error) {
    if (isAbortError(error)) throw error;
    // Keep the previous token when the refresh fails.
  }

  return cachedToken;
}

async function getToken(forceRefresh = false): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);

  if (!forceRefresh) {
    if (cachedTokenExp > nowSec + 3600) return cachedToken;
    const persisted = readPersistedToken();
    if (persisted && persisted.exp > nowSec + 3600) {
      cachedToken = persisted.token;
      cachedTokenExp = persisted.exp;
      return cachedToken;
    }
  }

  if (!tokenRefresh) {
    tokenRefresh = refreshToken().finally(() => {
      tokenRefresh = null;
    });
  }
  return tokenRefresh;
}

async function authorizedGet(
  url: string,
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<AuthorizedResponse> {
  const query = new URLSearchParams(params).toString();
  const target = query ? `${url}?${query}` : url;

  const attempt = async (token: string): Promise<AuthorizedResponse> => {
    const response = await fetchWithTimeout(
      target,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Origin: 'https://music.apple.com',
          Referer: 'https://music.apple.com/',
          'User-Agent': WEB_USER_AGENT,
          Accept: 'application/json',
        },
      },
      25_000,
      signal,
    );
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { status: response.status, body };
  };

  const first = await attempt(await getToken());
  if (first.status !== 401) return first;
  return attempt(await getToken(true));
}

function asObject(value: unknown): Record<string, any> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, any>)
    : null;
}

function asArray(value: unknown): any[] {
  return Array.isArray(value) ? value : [];
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function isBlacklisted(name: string, collection: string): boolean {
  const nameLower = name.toLowerCase();
  const collectionLower = collection.toLowerCase();
  return (
    nameLower.includes('playlist') ||
    nameLower.includes('set list') ||
    collectionLower.includes('playlist') ||
    collectionLower.includes('set list') ||
    nameLower.includes('essentials') ||
    collectionLower.includes('essentials') ||
    collectionLower.includes('dj mix') ||
    collectionLower.includes('mixed') ||
    collectionLower.includes('apple music') ||
    collectionLower.includes("today's hits") ||
    nameLower.includes('session') ||
    collectionLower.includes('session')
  );
}

function extractEditorialVideoUrl(
  editorialVideo: Record<string, any>,
): string | null {
  const assets = EDITORIAL_VIDEO_KEYS.map(key =>
    asObject(editorialVideo[key]),
  ).filter((value): value is Record<string, any> => value !== null);

  for (const asset of assets) {
    const video =
      stringValue(asset.video) ??
      stringValue(asset.videoUrl) ??
      stringValue(asset.hlsUrl) ??
      stringValue(asset.url);
    if (video?.trim()) return video;
  }
  return null;
}

function albumIdFromUrl(attributes: Record<string, any>): string | null {
  const url = stringValue(attributes.url);
  if (!url) return null;
  const albumPath = url.split('/album/')[1]?.split('?')[0] ?? '';
  const id = albumPath.split('/').pop() ?? '';
  return /^\d+$/.test(id) ? id : null;
}

function resolveAlbumId(
  result: Record<string, any>,
  attributes: Record<string, any>,
): string | null {
  const resultType = stringValue(result.type);
  if (resultType === 'albums') return stringValue(result.id);
  if (resultType !== 'songs') return null;

  const relationships = asObject(result.relationships);
  const relatedAlbumId = stringValue(
    asObject(asArray(asObject(relationships?.albums)?.data)[0])?.id,
  );
  return (
    relatedAlbumId ??
    stringValue(attributes.collectionId) ??
    albumIdFromUrl(attributes)
  );
}

function scoreSearchResult(
  result: Record<string, any>,
  term: string,
  artist: string,
  album?: string | null,
): number | null {
  const attributes = asObject(result.attributes);
  if (!attributes) return null;

  const resultArtist = stringValue(attributes.artistName) ?? '';
  const name = stringValue(attributes.name) ?? '';
  const collection = stringValue(attributes.collectionName) ?? '';
  const nameLower = name.toLowerCase();
  const collectionLower = collection.toLowerCase();

  if (isBlacklisted(nameLower, collectionLower)) return null;
  if (!artistsMatch(artist, resultArtist)) return null;

  let score = resultArtist.toLowerCase() === artist.toLowerCase() ? 10 : 5;

  if (nameLower === term.toLowerCase()) score += 15;
  else if (
    nameLower.includes(term.toLowerCase()) ||
    term.toLowerCase().includes(nameLower)
  ) {
    score += 7;
  } else {
    score -= 10;
  }

  for (const word of EDITION_WORDS) {
    const inTerm = term.toLowerCase().includes(word);
    const inResult = nameLower.includes(word);
    if (inTerm && inResult) score += 5;
    else if (!inTerm && inResult) score -= 3;
  }

  if (album?.trim() && collection.trim()) {
    if (collectionLower === album.toLowerCase()) score += 20;
    else if (
      collectionLower.includes(album.toLowerCase()) ||
      album.toLowerCase().includes(collectionLower)
    ) {
      score += 10;
    }
  }

  return score;
}

async function fetchMotionArtwork(
  albumId: string,
  storefront: string,
  fallbackArtist: string | null,
  titleOverride?: string | null,
  artistOverride?: string | null,
  signal?: AbortSignal,
): Promise<CanvasArtwork | null> {
  if (albumId.startsWith('pl.')) return null;

  try {
    const response = await authorizedGet(
      `${AMP_BASE_URL}/v1/catalog/${storefront}/albums/${albumId}`,
      { extend: 'editorialVideo', include: 'tracks' },
      signal,
    );
    if (response.status !== 200) return null;

    const root = asObject(response.body);
    const album = asObject(asArray(root?.data)[0]);
    const attributes = asObject(album?.attributes);
    if (!album || !attributes) return null;

    const albumName = stringValue(attributes.name) ?? '';
    const artistName =
      stringValue(attributes.artistName) ?? fallbackArtist ?? '';

    if (isBlacklisted(albumName, '')) return null;

    const editorialVideo = asObject(attributes.editorialVideo);
    const video = editorialVideo
      ? extractEditorialVideoUrl(editorialVideo)
      : null;
    if (!video) return null;

    return {
      name: titleOverride ?? albumName,
      artist: artistOverride ?? artistName,
      albumId,
      albumName,
      animated: video,
    };
  } catch (error) {
    if (isAbortError(error)) throw error;
    return null;
  }
}

async function searchAndFetchMotion(
  term: string,
  artist: string,
  album: string | null | undefined,
  storefront: string,
  type: 'albums' | 'songs',
  signal?: AbortSignal,
): Promise<CanvasArtwork | null> {
  try {
    let query = term.toLowerCase().includes(artist.toLowerCase())
      ? term
      : `${artist} ${term}`;
    if (album?.trim() && !query.toLowerCase().includes(album.toLowerCase())) {
      query = `${query} ${album}`;
    }

    const response = await authorizedGet(
      `${AMP_BASE_URL}/v1/catalog/${storefront}/search`,
      {
        term: query,
        types: type,
        limit: '10',
        extend: 'editorialVideo',
        include: 'albums',
      },
      signal,
    );
    if (response.status !== 200) return null;

    const root = asObject(response.body);
    const rawResults = asArray(asObject(asObject(root?.results)?.[type])?.data);

    const scored = rawResults
      .map(item => {
        const obj = asObject(item);
        if (!obj) return null;
        const score = scoreSearchResult(obj, term, artist, album);
        return score === null ? null : { score, item: obj };
      })
      .filter(
        (value): value is { score: number; item: Record<string, any> } =>
          value !== null,
      )
      .sort((a, b) => b.score - a.score);

    for (const { score, item } of scored) {
      if (score < 12) continue;

      const attributes = asObject(item.attributes);
      if (!attributes) continue;

      const resultName = stringValue(attributes.name) ?? '';
      const resultArtist = stringValue(attributes.artistName) ?? '';
      const resultType = stringValue(item.type);
      const targetAlbumId = resolveAlbumId(item, attributes);

      if (!targetAlbumId || targetAlbumId.startsWith('pl.')) continue;

      const editorialVideo = asObject(attributes.editorialVideo);
      if (editorialVideo) {
        const video = extractEditorialVideoUrl(editorialVideo);
        if (video) {
          const resolvedAlbumName =
            resultType === 'songs'
              ? stringValue(attributes.collectionName)
              : resultName;
          return {
            name: resultName,
            artist: resultArtist,
            albumId: targetAlbumId,
            albumName: resolvedAlbumName,
            animated: video,
          };
        }
      }

      const fetched = await fetchMotionArtwork(
        targetAlbumId,
        storefront,
        resultArtist,
        resultType === 'songs' ? stringValue(attributes.name) : null,
        resultType === 'songs' ? resultArtist : null,
        signal,
      );
      if (fetched) return fetched;
    }

    return null;
  } catch (error) {
    if (isAbortError(error)) throw error;
    return null;
  }
}

function cacheKey(prefix: string, ...parts: string[]): string {
  return `${prefix}|${parts.map(part => part.trim().toLowerCase()).join('|')}`;
}

/**
 * Finds animated artwork for an album. `artist` may be a full credit string.
 */
export function getAppleMusicCanvasByAlbumArtist(
  album: string,
  artist: string,
  storefront: string = getStorefront(),
  signal?: AbortSignal,
): Promise<CanvasArtwork | null> {
  const key = cacheKey('apple-sa', album, artist, storefront);
  const cached = readCanvasCache<CanvasArtwork | null>(key);
  if (cached !== undefined) return Promise.resolve(cached);

  return dedupe(key, async () => {
    const result = await searchAndFetchMotion(
      album,
      artist,
      album,
      storefront,
      'albums',
      signal,
    );
    writeCanvasCache(
      key,
      result,
      result ? CANVAS_CACHE_TTL_MS : CANVAS_NEGATIVE_TTL_MS,
    );
    return result;
  });
}

/** Finds animated artwork for a song, falling back to its album. */
export function getAppleMusicCanvasBySongArtist(
  song: string,
  artist: string,
  album?: string | null,
  storefront: string = getStorefront(),
  signal?: AbortSignal,
): Promise<CanvasArtwork | null> {
  const key = cacheKey('apple-song', song, artist, album ?? '', storefront);
  const cached = readCanvasCache<CanvasArtwork | null>(key);
  if (cached !== undefined) return Promise.resolve(cached);

  return dedupe(key, async () => {
    const result = await searchAndFetchMotion(
      song,
      artist,
      album,
      storefront,
      'songs',
      signal,
    );
    writeCanvasCache(
      key,
      result,
      result ? CANVAS_CACHE_TTL_MS : CANVAS_NEGATIVE_TTL_MS,
    );
    return result;
  });
}

/** Finds animated artwork for a known Apple Music album id. */
export function getAppleMusicCanvasByAlbumId(
  albumId: string,
  storefront: string = getStorefront(),
  signal?: AbortSignal,
): Promise<CanvasArtwork | null> {
  const key = cacheKey('apple-id', albumId, storefront);
  const cached = readCanvasCache<CanvasArtwork | null>(key);
  if (cached !== undefined) return Promise.resolve(cached);

  return dedupe(key, async () => {
    const result = await fetchMotionArtwork(
      albumId,
      storefront,
      null,
      null,
      null,
      signal,
    );
    writeCanvasCache(
      key,
      result,
      result ? CANVAS_CACHE_TTL_MS : CANVAS_NEGATIVE_TTL_MS,
    );
    return result;
  });
}

/** Exposed for unit tests. */
export const __appleMusicInternals = {
  scoreSearchResult,
  resolveAlbumId,
  extractEditorialVideoUrl,
  albumIdFromUrl,
};
