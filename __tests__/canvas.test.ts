import {
  isCanvasCandidateValid,
  normalizeCanvasArtistName,
  normalizeCanvasSongTitle,
  resolveCanvasCandidates,
} from '../src/services/canvas';
import { clearCanvasCaches } from '../src/services/canvas/cache';
import {
  formatTidalVideoUrl,
  getTidalCanvasBySongArtist,
} from '../src/services/canvas/tidal';
import { canvasMimeType } from '../src/services/canvas/types';

const FUTURE_EXP = Math.floor(Date.now() / 1000) + 60 * 60 * 24;

function base64Url(value: string): string {
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let output = '';
  for (let index = 0; index < value.length; index += 3) {
    const first = value.charCodeAt(index);
    const second = value.charCodeAt(index + 1);
    const third = value.charCodeAt(index + 2);
    const triplet =
      (first << 16) |
      ((Number.isNaN(second) ? 0 : second) << 8) |
      (Number.isNaN(third) ? 0 : third);
    output += alphabet[(triplet >> 18) & 63];
    output += alphabet[(triplet >> 12) & 63];
    if (!Number.isNaN(second)) output += alphabet[(triplet >> 6) & 63];
    if (!Number.isNaN(third)) output += alphabet[triplet & 63];
  }
  return output;
}

function jwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
) {
  return [
    base64Url(JSON.stringify(header)),
    base64Url(JSON.stringify(payload)),
    'signature',
  ].join('.');
}

const WEB_TOKEN = jwt({ alg: 'ES256', kid: 'WebPlayKid' }, { exp: FUTURE_EXP });

function response(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

function textResponse(body: string, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
    json: async () => JSON.parse(body),
  } as unknown as Response;
}

describe('canvas title/artist normalisation', () => {
  it('strips video and lyric noise from song titles', () => {
    expect(normalizeCanvasSongTitle('Song Name (Official Music Video)')).toBe(
      'Song Name',
    );
    expect(normalizeCanvasSongTitle('Song Name [Remastered 2011]')).toBe(
      'Song Name',
    );
    expect(normalizeCanvasSongTitle('Song Name (feat. Other Artist)')).toBe(
      'Song Name',
    );
  });

  it('uses the first credited artist', () => {
    expect(normalizeCanvasArtistName('Main Artist feat. Guest')).toBe(
      'Main Artist',
    );
    expect(normalizeCanvasArtistName('A & B')).toBe('A');
  });
});

describe('canvas candidate validation', () => {
  const request = { title: 'Song', artist: 'Artist', album: 'Album' };

  it('accepts a matching artist and title', () => {
    expect(
      isCanvasCandidateValid(
        {
          name: 'Song',
          artist: 'Artist',
          albumName: 'Album',
          animated: 'https://example.com/a.m3u8',
        },
        request,
      ),
    ).toBe(true);
  });

  it('accepts an album match when the song title differs', () => {
    expect(
      isCanvasCandidateValid(
        {
          name: 'Album',
          artist: 'Artist',
          albumName: 'Album',
          animated: 'https://example.com/a.m3u8',
        },
        request,
      ),
    ).toBe(true);
  });

  it('rejects a different artist', () => {
    expect(
      isCanvasCandidateValid(
        {
          name: 'Song',
          artist: 'Someone Else',
          albumName: 'Album',
          animated: 'https://example.com/a.m3u8',
        },
        request,
      ),
    ).toBe(false);
  });

  it('rejects results without a playable URL', () => {
    expect(
      isCanvasCandidateValid({ name: 'Song', artist: 'Artist' }, request),
    ).toBe(false);
  });
});

describe('Tidal canvas', () => {
  it('formats a five-part video cover id', () => {
    expect(formatTidalVideoUrl('aa-bb-cc-dd-ee')).toBe(
      'https://resources.tidal.com/videos/aa/bb/cc/dd/ee/1280x1280.mp4',
    );
    expect(formatTidalVideoUrl('invalid')).toBeNull();
  });

  it('resolves a track video cover', async () => {
    globalThis.fetch = jest.fn(async () =>
      response({
        tracks: {
          items: [
            {
              title: 'Tidal Song',
              artists: [{ name: 'Tidal Artist' }],
              album: { title: 'Tidal Album', videoCover: '11-22-33-44-55' },
            },
          ],
        },
      }),
    ) as unknown as typeof fetch;

    const artwork = await getTidalCanvasBySongArtist(
      'Tidal Song',
      'Tidal Artist',
      'Tidal Album',
    );

    expect(artwork?.videoUrl).toBe(
      'https://resources.tidal.com/videos/11/22/33/44/55/1280x1280.mp4',
    );
  });
});

describe('canvas resolution chain', () => {
  beforeEach(() => {
    clearCanvasCaches();
    jest.restoreAllMocks();
  });

  it('resolves Apple Music motion artwork, then falls back to Tidal', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.includes('music.apple.com/us/browse')) {
        return textResponse(
          '<html><script src="/assets/index~abc123.js"></script></html>',
        );
      }
      if (url.includes('music.apple.com/assets/index~abc123.js')) {
        return textResponse(`window.token="${WEB_TOKEN}"`);
      }
      if (url.includes('amp-api.music.apple.com')) {
        if (url.includes('types=albums')) {
          return response({ results: { albums: { data: [] } } });
        }
        return response({
          results: {
            songs: {
              data: [
                {
                  id: '999',
                  type: 'songs',
                  attributes: {
                    name: 'Chain Song',
                    artistName: 'Chain Artist',
                    collectionName: 'Chain Album',
                    editorialVideo: {
                      motionDetailTall: {
                        video: 'https://example.com/apple-canvas.m3u8',
                      },
                    },
                  },
                  relationships: { albums: { data: [{ id: '456' }] } },
                },
              ],
            },
          },
        });
      }
      if (url.includes('api.tidal.com')) {
        return response({
          tracks: {
            items: [
              {
                title: 'Chain Song',
                artists: [{ name: 'Chain Artist' }],
                album: {
                  title: 'Chain Album',
                  videoCover: 'aa-bb-cc-dd-ee',
                },
              },
            ],
          },
        });
      }
      return response({}, 404);
    }) as unknown as typeof fetch;

    const candidates = await resolveCanvasCandidates({
      title: 'Chain Song',
      artist: 'Chain Artist',
      album: 'Chain Album',
      source: 'auto',
    });

    expect(candidates.map(item => item.animated ?? item.videoUrl)).toEqual([
      'https://example.com/apple-canvas.m3u8',
      'https://resources.tidal.com/videos/aa/bb/cc/dd/ee/1280x1280.mp4',
    ]);
  });

  it('only queries the selected provider', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.tidal.com')) {
        return response({
          tracks: {
            items: [
              {
                title: 'Only Tidal',
                artists: [{ name: 'Tidal Only' }],
                album: { title: 'Only Album', videoCover: '01-02-03-04-05' },
              },
            ],
          },
        });
      }
      return response({}, 404);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const candidates = await resolveCanvasCandidates({
      title: 'Only Tidal',
      artist: 'Tidal Only',
      album: 'Only Album',
      source: 'tidal',
    });

    expect(candidates).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('canvas mime type', () => {
  it('detects HLS and mp4 sources', () => {
    expect(canvasMimeType('https://example.com/a.m3u8?token=1')).toBe(
      'application/x-mpegURL',
    );
    expect(canvasMimeType('https://example.com/a.mp4')).toBe('video/mp4');
  });
});
