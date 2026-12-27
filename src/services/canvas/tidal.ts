/**
 * Tidal video-cover ("Canvas") provider.
 *
 * Ported from cosmictaserdev-creator/Convx (GPL-3.0),
 * `canvas/src/main/kotlin/com/convx/music/canvas/TidalCanvasProvider.kt`.
 *
 * Tidal exposes a `videoCover` id on tracks/albums through its public embed
 * API. The id is turned into a 1280x1280 mp4 URL. Results are cached for 24h.
 */

import { CanvasArtwork } from './types';
import {
  CANVAS_CACHE_TTL_MS,
  CANVAS_NEGATIVE_TTL_MS,
  readCanvasCache,
  writeCanvasCache,
} from './cache';
import {
  dedupe,
  fetchWithTimeout,
  getCountryCode,
  isAbortError,
  normalizeArtistNames,
} from './util';

const BASE_URL = 'https://api.tidal.com/v1/';
const TIDAL_TOKEN = 'vNVdglQOjFJJGG2U';

interface TidalSearchOptions {
  query: string;
  types: 'TRACKS' | 'ALBUMS';
  songValidation?: string | null;
  artistValidation?: string | null;
  albumValidation?: string | null;
  signal?: AbortSignal;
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

function findSearchSection(
  source: unknown,
  key: string,
): Record<string, any> | null {
  if (Array.isArray(source)) {
    for (const element of source) {
      const found = findSearchSection(element, key);
      if (found) return found;
    }
    return null;
  }

  const object = asObject(source);
  if (!object) return null;
  if (Array.isArray(object.items)) return object;

  const preferred = object[key];
  if (preferred !== undefined) {
    const found = findSearchSection(preferred, key);
    if (found) return found;
  }

  for (const [childKey, value] of Object.entries(object)) {
    if (childKey === key) continue;
    const found = findSearchSection(value, key);
    if (found) return found;
  }
  return null;
}

/** `aa-bb-cc-dd-ee` -> https://resources.tidal.com/videos/aa/bb/cc/dd/ee/1280x1280.mp4 */
export function formatTidalVideoUrl(id: string): string | null {
  const parts = id.split('-');
  if (parts.length !== 5) return null;
  return `https://resources.tidal.com/videos/${parts.join('/')}/1280x1280.mp4`;
}

async function searchOnTidal({
  query,
  types,
  songValidation,
  artistValidation,
  albumValidation,
  signal,
}: TidalSearchOptions): Promise<CanvasArtwork | null> {
  try {
    const params = new URLSearchParams({
      query,
      limit: '10',
      types,
      countryCode: getCountryCode(),
    });
    const response = await fetchWithTimeout(
      `${BASE_URL}search?${params.toString()}`,
      {
        headers: {
          'X-Tidal-Token': TIDAL_TOKEN,
          Accept: 'application/json',
        },
      },
      30_000,
      signal,
    );
    if (!response.ok) return null;

    const root = await response.json();
    const section = findSearchSection(root, types.toLowerCase());
    if (!section) return null;

    const items = asArray(section.items);
    const requestedArtists = artistValidation
      ? normalizeArtistNames(artistValidation)
      : null;

    for (const item of items) {
      const object = asObject(item);
      if (!object) continue;

      const resultTitle = stringValue(object.title);

      if (
        songValidation &&
        resultTitle &&
        !resultTitle.toLowerCase().includes(songValidation.toLowerCase())
      ) {
        continue;
      }

      if (
        albumValidation &&
        resultTitle &&
        !resultTitle.toLowerCase().includes(albumValidation.toLowerCase()) &&
        !albumValidation.toLowerCase().includes(resultTitle.toLowerCase())
      ) {
        continue;
      }

      // Tidal returns artists as either a top-level object or an array.
      const artists = asArray(object.artists);
      const primaryArtist =
        stringValue(asObject(object.artist)?.name) ??
        stringValue(asObject(artists[0])?.name);

      if (requestedArtists && primaryArtist) {
        const returnedArtists = normalizeArtistNames(primaryArtist);
        const matches = requestedArtists.some(requested =>
          returnedArtists.some(
            returned =>
              returned.includes(requested) || requested.includes(returned),
          ),
        );
        if (!matches) continue;
      }

      const albumObject = types === 'TRACKS' ? asObject(object.album) : object;
      const videoCover = stringValue(albumObject?.videoCover);
      if (!videoCover) continue;

      const videoUrl = formatTidalVideoUrl(videoCover);
      if (!videoUrl) continue;

      return {
        name: resultTitle ?? songValidation ?? albumValidation ?? '',
        artist: primaryArtist ?? artistValidation ?? '',
        videoUrl,
        albumName:
          types === 'TRACKS' ? stringValue(albumObject?.title) : resultTitle,
      };
    }
  } catch (error) {
    // Tidal artwork is optional; request and response failures return nothing.
    if (isAbortError(error)) throw error;
  }
  return null;
}

function cacheKey(prefix: string, ...parts: string[]): string {
  return `${prefix}|${parts.map(part => part.trim().toLowerCase()).join('|')}`;
}

export function getTidalCanvasBySongArtist(
  song: string,
  artist: string,
  album?: string | null,
  signal?: AbortSignal,
): Promise<CanvasArtwork | null> {
  const key = cacheKey('tidal-song', song, artist, album ?? '');
  const cached = readCanvasCache<CanvasArtwork | null>(key);
  if (cached !== undefined) return Promise.resolve(cached);

  const query = album?.trim()
    ? `${album} ${artist} ${song}`
    : `${artist} ${song}`;

  return dedupe(key, async () => {
    const result = await searchOnTidal({
      query,
      types: 'TRACKS',
      songValidation: song,
      artistValidation: artist,
      signal,
    });
    writeCanvasCache(
      key,
      result,
      result ? CANVAS_CACHE_TTL_MS : CANVAS_NEGATIVE_TTL_MS,
    );
    return result;
  });
}

export function getTidalCanvasByAlbumArtist(
  album: string,
  artist: string,
  signal?: AbortSignal,
): Promise<CanvasArtwork | null> {
  const key = cacheKey('tidal-album', album, artist);
  const cached = readCanvasCache<CanvasArtwork | null>(key);
  if (cached !== undefined) return Promise.resolve(cached);

  return dedupe(key, async () => {
    const result = await searchOnTidal({
      query: `${album} ${artist}`,
      types: 'ALBUMS',
      artistValidation: artist,
      albumValidation: album,
      signal,
    });
    writeCanvasCache(
      key,
      result,
      result ? CANVAS_CACHE_TTL_MS : CANVAS_NEGATIVE_TTL_MS,
    );
    return result;
  });
}

/** Exposed for unit tests. */
export const __tidalInternals = { findSearchSection, searchOnTidal };
