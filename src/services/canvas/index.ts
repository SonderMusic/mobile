/**
 * Canvas resolution chain.
 *
 * Ported from cosmictaserdev-creator/Convx (GPL-3.0), combining the ordering
 * and validation logic from `PlayerClassicState.kt`, `Thumbnail.kt` and
 * `CanvasAlbum.kt`, with the Spotify/YouTube-backed providers omitted because
 * Sonder has no web-player session for them.
 */

import {
  getAppleMusicCanvasByAlbumArtist,
  getAppleMusicCanvasBySongArtist,
} from './apple-music';
import {
  CANVAS_CACHE_TTL_MS,
  CANVAS_NEGATIVE_TTL_MS,
  readCanvasCache,
  readProvenCanvas,
  writeCanvasCache,
  writeProvenCanvas,
} from './cache';
import { getTidalCanvasBySongArtist } from './tidal';
import { preferredAnimationUrl } from './types';
import type { CanvasArtwork, CanvasSource } from './types';
import {
  artistsMatch,
  dedupe,
  getStorefront,
  normalizeWhitespace,
} from './util';

export interface CanvasRequest {
  title: string;
  artist: string;
  album?: string | null;
}

export interface CanvasResolveOptions extends CanvasRequest {
  source: CanvasSource;
  signal?: AbortSignal;
}

const ARTIST_SPLIT =
  /(?:\s*,\s*|\s*&\s*|\s+×\s+|\s+x\s+|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b)/i;

const SONG_TITLE_NOISE = [
  /\s*\[[^\]]*]/g,
  /\s*\((?:feat\.?|ft\.?|featuring|with)\b[^)]*\)/gi,
  /\s*\((?:official\s*)?(?:music\s*)?(?:video|mv|lyrics?|audio|visualizer|live|remaster(?:ed)?|version|edit|mix|remix)[^)]*\)/gi,
  /\s*-\s*(?:official\s*)?(?:music\s*)?(?:video|mv|lyrics?|audio|visualizer|live|remaster(?:ed)?|version|edit|mix|remix)\b.*$/gi,
];

/** Strips video/lyric/edition noise from a track title before searching. */
export function normalizeCanvasSongTitle(raw: string): string {
  let value = raw;
  for (const pattern of SONG_TITLE_NOISE) value = value.replace(pattern, '');
  return normalizeWhitespace(value)
    .replace(/^-+|-+$/g, '')
    .trim();
}

/** Uses only the first credited artist ("A feat. B" -> "A"). */
export function normalizeCanvasArtistName(raw: string): string {
  const first = raw.split(ARTIST_SPLIT, 2)[0] ?? '';
  return normalizeWhitespace(first);
}

function normalized(value: string | null | undefined): string {
  return normalizeWhitespace(value ?? '').toLowerCase();
}

function titlesMatch(left: string, right: string): boolean {
  const a = normalized(left);
  const b = normalized(right);
  if (!a || !b) return false;
  if (a === b) return true;
  // Short substrings ("Intro") cause false positives.
  if (Math.min(a.length, b.length) < 4) return false;
  return a.includes(b) || b.includes(a);
}

function albumsMatch(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  const a = normalized(left);
  const b = normalized(right);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

/**
 * Rejects a provider's result if it names a different artist or neither the
 * song nor the album matches. This is the client-side safety check Convx runs
 * after every lookup.
 */
export function isCanvasCandidateValid(
  artwork: CanvasArtwork,
  request: CanvasRequest,
): boolean {
  if (!preferredAnimationUrl(artwork)) return false;

  if (
    artwork.artist &&
    request.artist &&
    !artistsMatch(request.artist, artwork.artist)
  ) {
    return false;
  }

  const titleMatch = titlesMatch(artwork.name ?? '', request.title);
  const albumMatch = albumsMatch(artwork.albumName, request.album);

  // If the provider gave us nothing to compare, keep the artist check as the
  // only gate rather than discarding a usable video.
  if (!artwork.name && !artwork.albumName) return true;

  return titleMatch || albumMatch;
}

function requestKey(
  prefix: string,
  request: CanvasRequest,
  source: CanvasSource,
): string {
  return [
    prefix,
    normalized(request.title),
    normalized(request.artist),
    normalized(request.album),
    source,
  ].join('|');
}

async function fetchCandidates(
  request: CanvasRequest,
  source: CanvasSource,
  signal?: AbortSignal,
): Promise<CanvasArtwork[]> {
  const title = normalizeCanvasSongTitle(request.title);
  const artist = normalizeCanvasArtistName(request.artist);
  const album = request.album?.trim() || null;
  if (!title || !artist) return [];

  const storefront = getStorefront();
  const results: Array<CanvasArtwork | null> = [];

  if (source === 'auto') {
    if (album) {
      results.push(
        await getAppleMusicCanvasByAlbumArtist(
          album,
          artist,
          storefront,
          signal,
        ),
      );
    }
    results.push(
      await getAppleMusicCanvasBySongArtist(
        title,
        artist,
        album,
        storefront,
        signal,
      ),
    );
    results.push(
      await getTidalCanvasBySongArtist(title, artist, album, signal),
    );
  } else if (source === 'apple-music') {
    results.push(
      await getAppleMusicCanvasBySongArtist(
        title,
        artist,
        album,
        storefront,
        signal,
      ),
    );
  } else if (source === 'tidal') {
    results.push(
      await getTidalCanvasBySongArtist(title, artist, album, signal),
    );
  }

  const seen = new Set<string>();
  return results.filter((artwork): artwork is CanvasArtwork => {
    if (!artwork || !isCanvasCandidateValid(artwork, request)) return false;
    const url = preferredAnimationUrl(artwork);
    if (!url || seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}

/**
 * Returns every usable canvas for a track, best match first. The player walks
 * the list when a URL fails, so one dead CDN entry does not blank the screen.
 */
export function resolveCanvasCandidates(
  options: CanvasResolveOptions,
): Promise<CanvasArtwork[]> {
  const { source, signal, ...request } = options;
  const key = requestKey('resolve', request, source);

  const proven = readProvenCanvas<CanvasArtwork>(key);
  if (proven) return Promise.resolve([proven]);

  const cached = readCanvasCache<CanvasArtwork[]>(key);
  if (cached !== undefined) return Promise.resolve(cached);

  return dedupe(key, async () => {
    const candidates = await fetchCandidates(request, source, signal);
    if (signal?.aborted) return [];
    writeCanvasCache(
      key,
      candidates,
      candidates.length ? CANVAS_CACHE_TTL_MS : CANVAS_NEGATIVE_TTL_MS,
    );
    return candidates;
  });
}

/** Remembers artwork that actually rendered so later lookups skip the network. */
export function markCanvasProven(
  request: CanvasRequest,
  source: CanvasSource,
  artwork: CanvasArtwork,
): void {
  writeProvenCanvas(requestKey('resolve', request, source), artwork);
}

export { preferredAnimationUrl };
export type { CanvasArtwork, CanvasSource };
