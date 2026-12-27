import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { usePlaybackTarget } from '../src/hooks/usePlaybackTarget';
import { useRemote } from '../src/stores/sonder-remote';
import { lookupArtwork } from '../src/utils/lyrics';

jest.mock('../src/contexts/audio-player-context', () => ({
  useAudioPlayer: () => ({
    currentSong: { id: 'local' },
    isPlaying: true,
    currentTime: 1,
  }),
}));
jest.mock('../src/utils/subsonic', () => ({
  getCoverArtUrl: () => 'local.jpg',
}));
jest.mock('../src/utils/local-media', () => ({
  getLocalArtworkUri: () => null,
}));
jest.mock('../src/utils/offline-paths', () => ({}));
jest.mock('../src/stores/offline-downloads-store', () => ({
  useOfflineDownloadStore: { getState: () => ({ songs: {} }) },
}));
jest.mock('../src/utils/storage', () => ({
  getItem: () => null,
  STORES: { SETTINGS: 'settings' },
}));

const originalFetch = globalThis.fetch;
const request = jest.fn();
const response = (data: unknown) => ({ ok: true, json: async () => data });
const artwork = (name: string) =>
  response({
    resultCount: 1,
    results: [{ artistName: 'Band', artworkUrl100: name + '/100x100.jpg' }],
  });
function select(now: string) {
  useRemote.setState({
    session: {
      desktop: {
        origin: 'http://192.168.1.1:8080',
        name: 'Studio',
        token: 'test',
        guest: false,
      },
      state: {
        now,
        paused: false,
        position_ms: 2500,
        volume: 50,
        casting: false,
        muted: false,
        device: 'auto',
        devices: [],
        queue: [],
        history: [],
      },
    },
  });
}
beforeEach(() => {
  globalThis.fetch = request;
  request.mockReset();
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  useRemote.setState({ session: null });
});

test('both player views share the current cover and ignore a late result after skipping', async () => {
  let resolveFirst!: (value: unknown) => void;
  request
    .mockReturnValueOnce(
      new Promise(resolve => {
        resolveFirst = resolve;
      }),
    )
    .mockResolvedValueOnce(artwork('second'));
  let target!: ReturnType<typeof usePlaybackTarget>;
  function View() {
    target = usePlaybackTarget();
    return null;
  }
  let root!: ReactTestRenderer;
  select('Band — First');
  await act(async () => {
    root = create(
      <>
        <View />
        <View />
      </>,
    );
  });
  try {
    expect(request).toHaveBeenCalledTimes(1);
    expect(target.currentSong).toBeNull();
    expect(target.currentTime).toBe(2.5);
    await act(async () => select('Band — Second'));
    expect(target.coverUrl).toBe('second/600x600.jpg');
    await act(async () => resolveFirst(artwork('first')));
    expect(target.coverUrl).toBe('second/600x600.jpg');
    await act(async () => select(''));
    expect(target.coverUrl).toBeNull();
    expect(target.isPlaying).toBe(false);
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => {
      useRemote.setState({ session: null });
    });
    expect(target.coverUrl).toBe('local.jpg');
  } finally {
    await act(async () => root.unmount());
  }
});

test('artwork lookup falls back to Deezer and caches the result', async () => {
  request
    .mockResolvedValueOnce(response({ resultCount: 0 }))
    .mockResolvedValueOnce(
      response({ data: [{ album: { cover_xl: 'fallback.jpg' } }] }),
    );
  const result = await lookupArtwork('Artist', 'Song');
  expect(result.imageUrl).toBe('fallback.jpg');
  expect(request.mock.calls[0][0]).toContain('itunes.apple.com');
  expect(request.mock.calls[1][0]).toContain('deezer.com');
  expect(await lookupArtwork('Artist', 'Song')).toBe(result);
  expect(request).toHaveBeenCalledTimes(2);
});
