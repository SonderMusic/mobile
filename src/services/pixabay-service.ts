import { PIXABAY_API_KEY } from '@env';
import { getItem, setItem, STORES } from '../utils/storage';

export interface GenreImage {
  url: string;
  photographerName?: string;
  photographerUrl?: string;
  photoUrl: string;
}

interface CachedGenreImage extends GenreImage {
  cachedAt: number;
}

type GenreImageCache = Record<string, CachedGenreImage>;

interface PixabayPhoto {
  id?: number;
  pageURL?: string;
  type?: string;
  tags?: string;
  previewURL?: string;
  webformatURL?: string;
  largeImageURL?: string;
  imageWidth?: number;
  imageHeight?: number;
  user?: string;
  user_id?: number;
}

interface PixabaySearchResponse {
  hits?: PixabayPhoto[];
}

interface KnownGenreImage {
  id: number;
  url: string;
  pageUrl: string;
  photographerName?: string;
  photographerUrl?: string;
}

const CACHE_KEY = 'genre-images';
// Pixabay's webformatURL is only valid for 24 hours, so keep a safe buffer.
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 100;
const REQUEST_TIMEOUT_MS = 10_000;
const RATE_LIMIT_COOLDOWN_MS = 60 * 1000;
const SEARCH_RESULTS_PER_PAGE = 20;

const apiKey = PIXABAY_API_KEY?.trim() ?? '';
export const hasPixabayApiKey = apiKey.length > 0;

let cache: GenreImageCache | null = null;
const inFlight = new Map<string, Promise<GenreImage | null>>();
let apiKeyRejected = false;
let rateLimitedUntil = 0;

/**
 * Fixed Pixabay artwork for common genres. Using a known genre avoids the
 * search API entirely; the CDN URL contains the Pixabay photo id.
 */
const KNOWN_GENRE_IMAGES: Record<string, KnownGenreImage> = {
  'math rock': {
    id: 8011240,
    url: 'https://cdn.pixabay.com/photo/2023/05/22/18/11/guitar-8011240_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/guitar-music-e-guitar-8011240/',
  },
  rock: {
    id: 1658887,
    url: 'https://cdn.pixabay.com/photo/2016/09/10/11/11/musician-1658887_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/musician-guitar-song-rock-jazz-1658887/',
  },
  pop: {
    id: 1845432,
    url: 'https://cdn.pixabay.com/photo/2016/11/21/13/36/man-1845432_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/man-microphone-music-musician-1845432/',
  },
  jazz: {
    id: 6624725,
    url: 'https://cdn.pixabay.com/photo/2021/09/14/18/25/tenor-saxophone-6624725_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/tenor-saxophone-musical-instrument-6624725/',
    photographerName: 'EdgarSax',
    photographerUrl: 'https://pixabay.com/users/edgarsax-22901283/',
  },
  classical: {
    id: 1655558,
    url: 'https://cdn.pixabay.com/photo/2016/09/08/21/09/piano-1655558_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/piano-sheet-music-music-keyboard-1655558/',
    photographerName: 'stevepb',
    photographerUrl: 'https://pixabay.com/users/stevepb-282134/',
  },
  electronic: {
    id: 4595492,
    url: 'https://cdn.pixabay.com/photo/2019/11/02/01/15/headphones-4595492_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/headphones-laptop-dj-music-4595492/',
  },
  'african music': {
    id: 7347405,
    url: 'https://cdn.pixabay.com/photo/2022/07/27/08/07/african-man-7347405_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/african-man-drummer-drums-7347405/',
  },
  'asian music': {
    id: 10105934,
    url: 'https://cdn.pixabay.com/photo/2026/02/05/10/09/jonleong64-pipa-10105934_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/pipa-musician-lady-han-instrument-10105934/',
  },
  'hip hop': {
    id: 633110,
    url: 'https://cdn.pixabay.com/photo/2015/02/11/21/54/concert-633110_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/concert-scene-dj-music-rap-633110/',
  },
  'r&b': {
    id: 1147442,
    url: 'https://cdn.pixabay.com/photo/2016/01/18/20/58/cd-1147442_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/plates-cont-plate-drive-1147442/',
  },
  soul: {
    id: 4607987,
    url: 'https://cdn.pixabay.com/photo/2019/11/07/06/32/vinyl-4607987_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/vinyl-records-retro-music-4607987/',
    photographerName: 'Sunriseforever',
    photographerUrl: 'https://pixabay.com/users/sunriseforever-6314823/',
  },
  funk: {
    id: 3366041,
    url: 'https://cdn.pixabay.com/photo/2018/05/01/16/24/music-3366041_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/music-musician-instrument-jazz-3366041/',
    photographerName: 'Ri_Ya',
    photographerUrl: 'https://pixabay.com/users/ri_ya-12911237/',
  },
  blues: {
    id: 1835431,
    url: 'https://cdn.pixabay.com/photo/2016/11/18/15/44/audience-1835431_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/audience-concert-guitar-guitarist-1835431/',
  },
  country: {
    id: 349790,
    url: 'https://cdn.pixabay.com/photo/2014/05/21/15/18/musician-349790_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/musician-country-song-banjo-guitar-349790/',
  },
  folk: {
    id: 3205697,
    url: 'https://cdn.pixabay.com/photo/2018/03/07/10/46/accordion-3205697_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/accordion-instrument-3205697/',
  },
  punk: {
    id: 7327080,
    url: 'https://cdn.pixabay.com/photo/2022/07/17/10/27/deluge-7327080_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/deluge-punk-rock-punk-band-skirt-7327080/',
  },
  reggae: {
    id: 1518676,
    url: 'https://cdn.pixabay.com/photo/2016/07/15/10/48/musician-1518676_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/musician-tape-man-concert-1518676/',
    photographerName: 'photosforyou',
    photographerUrl: 'https://pixabay.com/users/photosforyou-124319/',
  },
  latin: {
    id: 2439132,
    url: 'https://cdn.pixabay.com/photo/2017/06/24/22/32/danzon-2439132_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/danzon-dance-mexican-couple-2439132/',
    photographerName: 'ManuCarrillo',
    photographerUrl: 'https://pixabay.com/users/manucarrillo-5719626/',
  },
  ambient: {
    id: 2187341,
    url: 'https://cdn.pixabay.com/photo/2017/03/30/06/24/gongs-2187341_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/gongs-brick-walls-seminar-room-2187341/',
    photographerName: 'nicola2070',
    photographerUrl: 'https://pixabay.com/users/nicola2070-4960961/',
  },
  house: {
    id: 8108375,
    url: 'https://cdn.pixabay.com/photo/2023/07/05/13/43/record-8108375_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/record-turntable-vinyl-music-sofa-8108375/',
  },
  techno: {
    id: 4856150,
    url: 'https://cdn.pixabay.com/photo/2020/02/17/11/01/dj-4856150_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/dj-music-disco-vinyl-audio-volume-4856150/',
    photographerName: 'sick-street-photography',
    photographerUrl:
      'https://pixabay.com/users/sick-street-photography-7865437/',
  },
  trance: {
    id: 7238254,
    url: 'https://cdn.pixabay.com/photo/2022/06/02/15/01/music-7238254_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/music-dj-party-night-life-dance-7238254/',
    photographerName: 'rohatsevci',
    photographerUrl: 'https://pixabay.com/users/rohatsevci-17923152/',
  },
  dance: {
    id: 2589091,
    url: 'https://cdn.pixabay.com/photo/2017/08/06/05/27/people-2589091_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/people-man-woman-dreadlocks-party-2589091/',
  },
  alternative: {
    id: 865657,
    url: 'https://cdn.pixabay.com/photo/2015/07/29/09/39/the-crowd-865657_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/crowd-fans-festival-punk-hair-865657/',
    photographerName: 'Tudor44',
    photographerUrl: 'https://pixabay.com/users/tudor44-2864748/',
  },
  soundtrack: {
    id: 7102511,
    url: 'https://cdn.pixabay.com/photo/2022/03/31/08/47/headphones-7102511_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/headphones-music-sky-cloud-7102511/',
  },
  films: {
    id: 2233656,
    url: 'https://cdn.pixabay.com/photo/2017/04/15/23/57/film-2233656_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/film-movie-cinema-reel-retro-2233656/',
  },
  games: {
    id: 5619105,
    url: 'https://cdn.pixabay.com/photo/2020/10/01/16/53/game-controller-5619105_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/game-controller-gamepad-technology-5619105/',
  },
  anime: {
    id: 4573698,
    url: 'https://cdn.pixabay.com/photo/2019/10/24/08/18/wondercon-4573698_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/wondercon-fighter-anime-costume-4573698/',
  },
  vocaloid: {
    id: 972730,
    url: 'https://cdn.pixabay.com/photo/2015/10/05/14/54/hatsune-miku-972730_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/hatsune-miku-doll-dollfie-manga-972730/',
  },
  acoustic: {
    id: 7775182,
    url: 'https://cdn.pixabay.com/photo/2023/02/07/21/25/violin-7775182_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/violin-orchestra-music-7775182/',
    photographerName: 'Ri_Ya',
    photographerUrl: 'https://pixabay.com/users/ri_ya-12911237/',
  },
  instrumental: {
    id: 5117328,
    url: 'https://cdn.pixabay.com/photo/2020/05/01/14/15/music-sheet-5117328_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/music-sheet-in-a-shadow-flute-piano-5117328/',
    photographerName: 'Ri_Ya',
    photographerUrl: 'https://pixabay.com/users/ri_ya-12911237/',
  },
  gospel: {
    id: 7297501,
    url: 'https://cdn.pixabay.com/photo/2022/07/02/15/39/song-7297501_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/song-choir-gospel-religion-church-7297501/',
  },
  disco: {
    id: 2722995,
    url: 'https://cdn.pixabay.com/photo/2017/09/06/20/52/disco-2722995_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/disco-party-celebration-mirror-ball-2722995/',
    photographerName: 'Bru-nO',
    photographerUrl: 'https://pixabay.com/users/bru-no-1161770/',
  },
  'k-pop': {
    id: 3005117,
    url: 'https://cdn.pixabay.com/photo/2017/12/08/05/41/people-3005117_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/people-dark-performance-artistic-3005117/',
  },
  'lo-fi': {
    id: 2706691,
    url: 'https://cdn.pixabay.com/photo/2017/09/02/08/56/casette-2706691_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/casette-compact-casette-cassette-2706691/',
  },
  opera: {
    id: 6967932,
    url: 'https://cdn.pixabay.com/photo/2022/01/26/04/49/opera-6967932_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/opera-mask-violin-music-classical-6967932/',
  },
  swing: {
    id: 7403791,
    url: 'https://cdn.pixabay.com/photo/2022/08/22/14/02/musician-7403791_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/musician-instrument-music-sag-jazz-7403791/',
  },
  world: {
    id: 6945921,
    url: 'https://cdn.pixabay.com/photo/2022/01/17/22/47/cello-6945921_1280.jpg',
    pageUrl: 'https://pixabay.com/photos/cello-musical-instrument-6945921/',
  },
  'drum and bass': {
    id: 3109364,
    url: 'https://cdn.pixabay.com/photo/2018/01/26/18/17/drums-3109364_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/drums-drum-set-background-music-3109364/',
    photographerName: 'paulbr75',
    photographerUrl: 'https://pixabay.com/users/paulbr75-2938186/',
  },
  salsa: {
    id: 1397961,
    url: 'https://cdn.pixabay.com/photo/2016/05/17/11/56/salsa-1397961_1280.jpg',
    pageUrl:
      'https://pixabay.com/photos/salsa-trinidad-cuba-music-street-1397961/',
  },
};

const GENRE_ALIASES: Record<string, string> = {
  african: 'african music',
  'afro beat': 'african music',
  afrobeat: 'african music',
  'alt rock': 'alternative',
  'alternative rock': 'alternative',
  asian: 'asian music',
  'classic rock': 'rock',
  'death metal': 'rock',
  'd&b': 'drum and bass',
  'drum & bass': 'drum and bass',
  'drum n bass': 'drum and bass',
  dnb: 'drum and bass',
  edm: 'electronic',
  electro: 'electronic',
  'electro music': 'electronic',
  electronica: 'electronic',
  film: 'films',
  'film music': 'films',
  'film score': 'films',
  'film scores': 'films',
  game: 'games',
  'game music': 'games',
  gamer: 'games',
  gaming: 'games',
  'video game': 'games',
  'video game music': 'games',
  'video games': 'games',
  videogame: 'games',
  videogames: 'games',
  grime: 'hip hop',
  'hard rock': 'rock',
  hardcore: 'punk',
  'heavy metal': 'rock',
  'hip-hop': 'hip hop',
  hiphop: 'hip hop',
  'indie rock': 'alternative',
  kpop: 'k-pop',
  'k pop': 'k-pop',
  'latin music': 'latin',
  latino: 'latin',
  'lo fi': 'lo-fi',
  lofi: 'lo-fi',
  'math-rock': 'math rock',
  movie: 'films',
  movies: 'films',
  'new age': 'ambient',
  'progressive rock': 'rock',
  'psychedelic rock': 'rock',
  'r and b': 'r&b',
  rap: 'hip hop',
  'rhythm and blues': 'r&b',
  rnb: 'r&b',
  'rock and roll': 'rock',
  'rock & roll': 'rock',
  trap: 'hip hop',
  'trip hop': 'electronic',
  'trip-hop': 'electronic',
  vocaloids: 'vocaloid',
};

const AI_GENERATED_PATTERN =
  /\b(ai[- ]?generated|ai[- ]?art|midjourney|stable[- ]?diffusion|dall[- ]?e|generative)\b/i;

export function normalizeGenre(genre: string): string {
  return genre.trim().toLowerCase().replace(/\s+/g, ' ');
}

function knownGenreKey(genre: string): string {
  const normalized = normalizeGenre(genre);
  return GENRE_ALIASES[normalized] ?? normalized;
}

export function getKnownGenreImage(genre: string): GenreImage | null {
  const entry = KNOWN_GENRE_IMAGES[knownGenreKey(genre)];
  if (!entry) return null;

  return {
    url: entry.url,
    photographerName: entry.photographerName,
    photographerUrl: entry.photographerUrl ?? entry.pageUrl,
    photoUrl: entry.pageUrl,
  };
}

function loadCache(): GenreImageCache {
  if (cache) return cache;

  try {
    const stored = getItem<GenreImageCache>(STORES.PIXABAY, CACHE_KEY);
    cache =
      stored && typeof stored === 'object' && !Array.isArray(stored)
        ? stored
        : {};
  } catch {
    cache = {};
  }

  return cache;
}

function saveGenreImage(genre: string, image: GenreImage): void {
  const next: GenreImageCache = {
    ...loadCache(),
    [normalizeGenre(genre)]: {
      ...image,
      cachedAt: Date.now(),
    },
  };

  const entries = Object.entries(next);
  if (entries.length > CACHE_MAX_ENTRIES) {
    entries
      .sort(([, a], [, b]) => a.cachedAt - b.cachedAt)
      .slice(0, entries.length - CACHE_MAX_ENTRIES)
      .forEach(([key]) => {
        delete next[key];
      });
  }

  cache = next;
  try {
    setItem(STORES.PIXABAY, CACHE_KEY, next);
  } catch {
    // Cache writes are best-effort; the image still renders for this session.
  }
}

export function getCachedGenreImage(genre: string): GenreImage | null {
  const key = normalizeGenre(genre);
  if (!key) return null;

  const entry = loadCache()[key];
  if (
    !entry ||
    !Number.isFinite(entry.cachedAt) ||
    Date.now() - entry.cachedAt > CACHE_TTL_MS ||
    !entry.url ||
    !entry.photoUrl
  ) {
    return null;
  }

  return {
    url: entry.url,
    photographerName: entry.photographerName,
    photographerUrl: entry.photographerUrl,
    photoUrl: entry.photoUrl,
  };
}

export function buildPixabaySearchUrl(
  genre: string,
  key: string = apiKey,
): string {
  const query = `${genre.trim()} music`;
  const params = [
    ['key', key],
    ['q', query],
    ['image_type', 'photo'],
    ['orientation', 'horizontal'],
    ['safesearch', 'true'],
    ['order', 'popular'],
    ['per_page', String(SEARCH_RESULTS_PER_PAGE)],
  ]
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('&');

  return `https://pixabay.com/api/?${params}`;
}

export function isAiGeneratedPixabayPhoto(photo: PixabayPhoto): boolean {
  return AI_GENERATED_PATTERN.test(
    [photo.tags, photo.pageURL, photo.user].filter(Boolean).join(' '),
  );
}

function isUsablePixabayPhoto(photo: PixabayPhoto): boolean {
  if (photo.type && photo.type !== 'photo') return false;
  if (isAiGeneratedPixabayPhoto(photo)) return false;
  if (
    typeof photo.imageWidth === 'number' &&
    typeof photo.imageHeight === 'number' &&
    photo.imageWidth < photo.imageHeight
  ) {
    return false;
  }

  return Boolean(photo.pageURL && (photo.webformatURL || photo.largeImageURL));
}

function securePixabayUrl(url: string): string {
  return url.replace(/^http:\/\//i, 'https://');
}

async function requestGenreImage(genre: string): Promise<GenreImage | null> {
  if (!hasPixabayApiKey || apiKeyRejected || Date.now() < rateLimitedUntil) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(buildPixabaySearchUrl(genre), {
      signal: controller.signal,
    });

    if (response.status === 400 || response.status === 401) {
      apiKeyRejected = true;
      return null;
    }

    if (response.status === 429) {
      rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
      return null;
    }

    if (!response.ok) return null;

    const data = (await response.json()) as PixabaySearchResponse;
    const photo = data.hits?.find(isUsablePixabayPhoto);
    if (!photo?.pageURL) return null;

    const url = photo.webformatURL ?? photo.largeImageURL;
    if (!url) return null;

    const photographerName = photo.user?.trim();
    const photographerUrl =
      photographerName && photo.user_id
        ? `https://pixabay.com/users/${encodeURIComponent(photographerName)}-${
            photo.user_id
          }/`
        : undefined;

    return {
      url: securePixabayUrl(url),
      photographerName,
      photographerUrl,
      photoUrl: securePixabayUrl(photo.pageURL),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchGenreImage(
  genre: string,
): Promise<GenreImage | null> {
  const key = normalizeGenre(genre);
  if (!key) return null;

  const known = getKnownGenreImage(genre);
  if (known) return known;

  const cached = getCachedGenreImage(genre);
  if (cached) return cached;

  const existing = inFlight.get(key);
  if (existing) return existing;

  const request = requestGenreImage(genre)
    .then(image => {
      if (image) saveGenreImage(genre, image);
      return image;
    })
    .catch(() => null)
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, request);
  return request;
}
