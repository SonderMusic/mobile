import subsonicService from '../src/utils/subsonic';
import { LOW_TRANSCODING_BITRATES } from '../src/types/transcoding';

const originalFetch = globalThis.fetch;

function jsonResponse(payload: unknown, headers?: Record<string, string>) {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
    headers: {
      get: (name: string) => headers?.[name.toLowerCase()] ?? null,
    },
  } as unknown as Response;
}

function subsonicResponse(data: Record<string, unknown>) {
  return jsonResponse({ 'subsonic-response': { status: 'ok', ...data } });
}

beforeEach(async () => {
  await subsonicService.clearCredentials();
  jest.clearAllMocks();
});

afterEach(async () => {
  await subsonicService.clearCredentials();
  globalThis.fetch = originalFetch;
});

it('discovers only matching OpenSubsonic formats and omits transcode parameters', async () => {
  const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/rest/ping?')) {
      return subsonicResponse({ type: 'generic' });
    }
    if (url.includes('getOpenSubsonicExtensions')) {
      expect(new URL(url).searchParams.get('u')).toBe('listener');
      expect(new URL(url).searchParams.get('t')).toBeTruthy();
      return subsonicResponse({
        openSubsonicExtensions: { extension: [{ name: 'transcoding' }] },
      });
    }
    if (url.includes('/rest/getRandomSongs?')) {
      return subsonicResponse({ randomSongs: { song: [{ id: 'sample-song' }] } });
    }
    if (url.includes('getTranscodeDecision')) {
      const formats = JSON.parse(String(init?.body)).transcodingProfiles.map(
        (profile: { container: string }) => profile.container,
      );
      const container = formats.includes('opus') ? 'opus' : formats[0];
      const canTranscode = formats.length > 1 || container === 'opus' || container === 'flac16';
      const actualContainer = container === 'mp3' ? 'ogg' : container;
      return subsonicResponse({
        transcodeDecision: {
          canTranscode,
          transcodeStream: {
            container: actualContainer,
            audioBitrate: container === 'flac16' ? 1411000 : 96000,
            transcodeParams: 'must-not-be-exposed',
            command: 'must-not-be-exposed',
          },
        },
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  expect((await subsonicService.setCredentials('listener', 'password', 'https://music.example')).success).toBe(true);
  const discovery = await subsonicService.discoverTranscoding(true);

  expect(discovery.status).toBe('ready');
  expect(discovery.source).toBe('opensubsonic');
  expect(discovery.profiles).toEqual([
    { id: 'opus:96', format: 'opus', rateKbps: 96, serverDefault: true },
    { id: 'flac16:1411', format: 'flac16', rateKbps: 1411, serverDefault: false },
  ]);
  expect(JSON.stringify(discovery)).not.toContain('must-not-be-exposed');
  expect(subsonicService.setSelectedTranscodingProfile('opus:96')).toBe(true);
  const streamUrl = new URL(
    subsonicService.generateStreamUrl(
      'sample-song',
      subsonicService.getSelectedTranscodingProfile(),
    )!,
  );
  expect(streamUrl.pathname).toBe('/rest/stream');
  expect(streamUrl.searchParams.get('id')).toBe('sample-song');
  expect(streamUrl.searchParams.get('format')).toBe('opus');
  expect(streamUrl.searchParams.get('maxBitRate')).toBe('96');
  expect(LOW_TRANSCODING_BITRATES).toEqual([
    24, 32, 48, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
  ]);
  expect(subsonicService.setSelectedTranscodingProfile('opus:24')).toBe(true);
  expect(subsonicService.getSelectedTranscodingProfile()).toMatchObject({
    id: 'opus:24',
    rateKbps: 24,
  });
  const bitrateUrl = new URL(
    subsonicService.generateStreamUrl(
      'sample-song',
      subsonicService.getSelectedTranscodingProfile(),
    )!,
  );
  expect(bitrateUrl.searchParams.get('maxBitRate')).toBe('24');
  expect(subsonicService.setSelectedTranscodingProfile('opus:23')).toBe(false);
  expect(subsonicService.setSelectedTranscodingProfile('opus:96')).toBe(true);
  const opusCacheKey = subsonicService.getTranscodingCacheKey('sample-song');
  expect(subsonicService.setSelectedTranscodingProfile('flac16:1411')).toBe(true);
  expect(subsonicService.getTranscodingCacheKey('sample-song')).not.toBe(opusCacheKey);
  await subsonicService.setCredentials('listener', 'password', 'https://other.example');
  expect(subsonicService.getTranscodingCacheKey('sample-song')).not.toBe(opusCacheKey);
});

it('uses Navidrome native authorization and keeps profile commands out of discovery results', async () => {
  const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/rest/ping?')) {
      return subsonicResponse({ type: 'navidrome', serverVersion: '0.54.0' });
    }
    if (url.endsWith('/auth/login')) {
      return jsonResponse({ id: 'client-id', token: 'nav-token' });
    }
    if (url.endsWith('/api/transcoding')) {
      expect(init?.headers).toMatchObject({
        'x-nd-authorization': 'Bearer nav-token',
        'x-nd-client-unique-id': 'client-id',
      });
      return jsonResponse([
        {
          targetFormat: 'opus',
          defaultBitRate: 96,
          serverDefault: true,
          command: 'must-not-be-exposed',
        },
      ]);
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  await subsonicService.setCredentials('listener', 'password', 'https://music.example');
  const discovery = await subsonicService.discoverTranscoding(true);

  expect(discovery).toMatchObject({
    status: 'ready',
    source: 'navidrome',
    profiles: [{ id: 'opus:96', format: 'opus', rateKbps: 96, serverDefault: true }],
  });
  expect(JSON.stringify(discovery)).not.toContain('must-not-be-exposed');
});

it('resets a selected profile to Original when a refresh removes server support', async () => {
  let supported = true;
  const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/rest/ping?')) return subsonicResponse({ type: 'generic' });
    if (url.includes('getOpenSubsonicExtensions')) {
      return subsonicResponse({
        openSubsonicExtensions: { extension: [{ name: 'transcoding' }] },
      });
    }
    if (url.includes('/rest/getRandomSongs?')) {
      return subsonicResponse({ randomSongs: { song: [{ id: 'sample-song' }] } });
    }
    if (url.includes('getTranscodeDecision')) {
      const profiles = JSON.parse(String(init?.body)).transcodingProfiles;
      return subsonicResponse({
        transcodeDecision: {
          canTranscode: supported && profiles.some((profile: { container: string }) => profile.container === 'opus'),
          transcodeStream: { container: 'opus', audioBitrate: 96000 },
        },
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await subsonicService.setCredentials('listener', 'password', 'https://music.example');

  await subsonicService.discoverTranscoding(true);
  expect(subsonicService.setSelectedTranscodingProfile('opus:96')).toBe(true);
  supported = false;
  const refreshed = await subsonicService.discoverTranscoding(true);

  expect(refreshed.status).toBe('none');
  expect(subsonicService.getSelectedTranscodingProfileId()).toBe('original');
});

it('checks the HTTP status and audio MIME type of an individual transcode', async () => {
  let responseStatus = 206;
  let contentType = 'audio/ogg';
  const cancel = jest.fn(async () => undefined);
  const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/rest/ping?')) {
      return subsonicResponse({ type: 'generic' });
    }
    if (url.includes('getOpenSubsonicExtensions')) {
      return subsonicResponse({
        openSubsonicExtensions: { extension: [{ name: 'transcoding' }] },
      });
    }
    if (url.includes('/rest/getRandomSongs?')) {
      return subsonicResponse({ randomSongs: { song: [{ id: 'sample-song' }] } });
    }
    if (url.includes('getTranscodeDecision')) {
      const formats = JSON.parse(String(init?.body)).transcodingProfiles;
      return subsonicResponse({
        transcodeDecision: {
          canTranscode: true,
          transcodeStream: { container: formats[0].container, audioBitrate: 96000 },
        },
      });
    }
    return {
      ok: responseStatus === 206,
      status: responseStatus,
      headers: { get: (name: string) => name.toLowerCase() === 'content-type' ? contentType : null },
      body: { cancel },
    } as unknown as Response;
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await subsonicService.setCredentials('listener', 'password', 'https://music.example');
  const discovery = await subsonicService.discoverTranscoding(true);
  expect(discovery.status).toBe('ready');
  const profile = discovery.profiles.find(item => item.format === 'opus')!;

  expect(await subsonicService.validateTranscodingStream('song-1', profile)).toEqual({ valid: true });
  expect(cancel).toHaveBeenCalledTimes(1);
  responseStatus = 503;
  contentType = 'text/plain';
  expect(await subsonicService.validateTranscodingStream('song-1', profile)).toMatchObject({
    valid: false,
    message: 'Server returned HTTP 503.',
  });
  expect(cancel).toHaveBeenCalledTimes(2);
});

it('reports unsupported servers without probing or inventing profiles', async () => {
  const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/rest/ping?')) return subsonicResponse({ type: 'generic' });
    if (url.includes('getOpenSubsonicExtensions')) {
      return subsonicResponse({ openSubsonicExtensions: { extension: [] } });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  await subsonicService.setCredentials('listener', 'password', 'https://music.example');
  const discovery = await subsonicService.discoverTranscoding(true);

  expect(discovery).toMatchObject({
    status: 'unavailable',
    source: 'opensubsonic',
    reason: 'unsupported',
    profiles: [],
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('keeps request failures distinct from a completed probe with no compatible profiles', async () => {
  let failProbes = false;
  const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/rest/ping?')) return subsonicResponse({ type: 'generic' });
    if (url.includes('getOpenSubsonicExtensions')) {
      return subsonicResponse({
        openSubsonicExtensions: { extension: [{ name: 'transcoding' }] },
      });
    }
    if (url.includes('/rest/getRandomSongs?')) {
      return subsonicResponse({ randomSongs: { song: [{ id: 'sample-song' }] } });
    }
    if (url.includes('getTranscodeDecision')) {
      if (failProbes) throw new Error('probe failed');
      const profiles = JSON.parse(String(init?.body)).transcodingProfiles;
      return subsonicResponse({
        transcodeDecision: {
          canTranscode: false,
          transcodeStream: { container: profiles[0].container },
        },
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await subsonicService.setCredentials('listener', 'password', 'https://music.example');

  const discovery = await subsonicService.discoverTranscoding(true);
  expect(discovery.status).toBe('none');
  expect(discovery.profiles).toEqual([]);

  failProbes = true;
  const failedDiscovery = await subsonicService.discoverTranscoding(true);
  expect(failedDiscovery).toMatchObject({
    status: 'unavailable',
    reason: 'request-failed',
    profiles: [],
  });
});
