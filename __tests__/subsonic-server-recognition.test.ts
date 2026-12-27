import subsonicService from '../src/utils/subsonic';

const originalFetch = globalThis.fetch;

function jsonResponse(payload: unknown, headers?: Record<string, string>) {
  return {
    ok: true,
    json: async () => payload,
    headers: {
      get: (name: string) => headers?.[name.toLowerCase()] ?? null,
    },
  } as unknown as Response;
}

beforeEach(async () => {
  await subsonicService.clearCredentials();
  jest.clearAllMocks();
});

afterEach(async () => {
  await subsonicService.clearCredentials();
  globalThis.fetch = originalFetch;
});

it('recognizes Navidrome and stores then rotates its native API token', async () => {
  const fetchMock = jest
    .fn()
    .mockResolvedValueOnce(
      jsonResponse({
        'subsonic-response': {
          status: 'ok',
          type: 'navidrome',
          serverVersion: '0.54.0',
        },
      }),
    )
    .mockResolvedValueOnce(
      jsonResponse({ id: 'client-id', token: 'initial-token' }),
    )
    .mockResolvedValueOnce(
      jsonResponse({}, { 'x-nd-authorization': 'Bearer rotated-token' }),
    );
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  const result = await subsonicService.setCredentials(
    'listener',
    'password',
    'https://music.example',
  );

  expect(result.success).toBe(true);
  expect(subsonicService.getServerInfo()).toEqual({
    type: 'navidrome',
    serverVersion: '0.54.0',
  });
  expect(subsonicService.getNavidromeToken()).toBe('initial-token');
  expect(fetchMock.mock.calls[1][0]).toBe('https://music.example/auth/login');
  expect(await subsonicService.refreshNavidromeToken()).toBe(true);
  expect(subsonicService.getNavidromeToken()).toBe('rotated-token');
  expect(fetchMock.mock.calls[2][0]).toBe(
    'https://music.example/api/keepalive/keepalive',
  );
  expect(fetchMock.mock.calls[2][1]).toMatchObject({
    headers: {
      'x-nd-authorization': 'Bearer initial-token',
      'x-nd-client-unique-id': 'client-id',
    },
  });
});

it('classifies unrecognized Subsonic servers as generic without requesting a Navidrome token', async () => {
  const fetchMock = jest.fn().mockResolvedValueOnce(
    jsonResponse({
      'subsonic-response': { status: 'ok', type: 'airsonic-advanced' },
    }),
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  const result = await subsonicService.setCredentials(
    'listener',
    'password',
    'https://music.example',
  );

  expect(result.success).toBe(true);
  expect(subsonicService.getServerInfo()).toEqual({ type: 'generic' });
  expect(subsonicService.getNavidromeToken()).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
