import {
  connect,
  currentTrack,
  disconnect,
  forget,
  pair,
  parseInvite,
  sendRemote,
  useRemote,
} from '../src/stores/sonder-remote';

jest.mock('react-native', () => ({ AppState: { currentState: 'active' } }));
jest.mock('../src/utils/storage', () => ({
  getItem: () => null,
  setItem: jest.fn(),
  STORES: { SETTINGS: 'settings' },
}));

const origin = 'http://192.168.1.5:43000';
const secret = 'a'.repeat(48);
const token = 'b'.repeat(48);
const link = origin + '/#' + secret;
const state = {
  now: '',
  paused: true,
  casting: false,
  position_ms: 0,
  volume: 70,
  muted: false,
  device: 'auto',
  devices: ['auto', 'DAC'],
  queue: [],
  history: [{ name: 'Last', artist: 'Singer' }],
  lyrics: ['ignored'],
  lyric_source: 'desktop',
};
const request = jest.fn();
const originalFetch = globalThis.fetch;
function response(data: unknown, status = 200) {
  return { ok: status === 200, status, json: async () => data };
}
beforeEach(() => {
  globalThis.fetch = request;
  request.mockReset();
  jest.useFakeTimers();
});
afterEach(() => {
  disconnect();
  useRemote.setState({ desktops: [] });
  globalThis.fetch = originalFetch;
  jest.useRealTimers();
});
test.each([
  'http://example.org:80',
  'http://192.168.01.4:80',
  'http://172.32.0.5:443',
  'http://10.2.3.4:99999',
  'http://8.8.8.8:8080',
])('rejects invalid or public origins %s', url => {
  expect(() => parseInvite(url + '/#' + secret)).toThrow();
});
test('pairs once, observes idle state and polls with the bearer token, ignoring desktop lyrics', async () => {
  request
    .mockResolvedValueOnce(response({ token, guest: false }))
    .mockResolvedValueOnce(response(state));
  await pair(link, 'Studio');
  const desktop = useRemote.getState().desktops[0];
  expect(desktop.name).toBe('Studio');
  expect(request).toHaveBeenCalledWith(
    origin + '/remote',
    expect.objectContaining({
      method: 'POST',
      headers: {
        Origin: origin,
        Authorization: 'Bearer ' + secret,
        'X-Command': 'pair',
      },
    }),
  );
  await connect(desktop);
  const idle = useRemote.getState().session!.state;
  expect(currentTrack(idle)).toBeNull();
  expect(idle.history).toEqual(state.history);
  expect(idle.devices).toEqual(state.devices);
  expect(idle).not.toHaveProperty('lyrics');
  expect(idle).not.toHaveProperty('lyric_source');
  const track = { artist: 'Artist — Band', name: 'Title', playing: true };
  request.mockResolvedValueOnce(
    response({ ...state, now: 'Artist — Band — Title', queue: [track] }),
  );
  await jest.advanceTimersByTimeAsync(1200);
  expect(currentTrack(useRemote.getState().session!.state)).toEqual(track);
  request.mockResolvedValueOnce(response(state));
  await sendRemote('queue=0');
  expect(request).toHaveBeenLastCalledWith(
    origin + '/remote',
    expect.objectContaining({
      headers: {
        Origin: origin,
        Authorization: 'Bearer ' + token,
        'X-Command': 'queue=0',
      },
    }),
  );
  forget(desktop);
  await jest.advanceTimersByTimeAsync(3000);
  expect(request).toHaveBeenCalledTimes(4);
  expect(useRemote.getState().session).toBeNull();
});
test('guests cannot send controls and expired sessions are removed', async () => {
  request
    .mockResolvedValueOnce(response({ token, guest: true }))
    .mockResolvedValueOnce(response(state))
    .mockResolvedValueOnce(response({}, 403));
  await pair(link, '');
  await connect(useRemote.getState().desktops[0]);
  await sendRemote('play');
  expect(request).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(1200);
  expect(useRemote.getState().session).toBeNull();
  expect(useRemote.getState().desktops).toEqual([]);
});
test('a late state response cannot reconnect after selecting the phone', async () => {
  request
    .mockResolvedValueOnce(response({ token, guest: false }))
    .mockResolvedValueOnce(response(state));
  await pair(link, '');
  const pending = connect(useRemote.getState().desktops[0]);
  disconnect();
  await pending;
  expect(useRemote.getState().session).toBeNull();
});
