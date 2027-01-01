import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AudioPlayerProvider, useAudioPlayer } from '../src/contexts/audio-player-context';
import { getOrCreatePlayer } from '../src/contexts/audio-player-bootstrap';
import subsonicService from '../src/utils/subsonic';
import type { SubsonicSong } from '../src/types/subsonic';
import { getItem, STORES } from '../src/utils/storage';
import NetInfo from '@react-native-community/netinfo';
import RNFS from 'react-native-fs';
import { useOfflineDownloadStore } from '../src/stores/offline-downloads-store';

jest.mock('@dablulite/rn-audio-stream', () => ({
  isAudioEnhancementAvailable: () => true,
}));
jest.mock('react-native-quick-crypto', () => require('node:crypto'));
jest.mock('../src/utils/storage', () => {
  const stores = new Map<string, unknown>();
  return {
    STORES: { SETTINGS: 'settings', SUBSONIC_SERVICE: 'subsonic' },
    getItem: (store: string, key: string) => stores.get(`${store}:${key}`) ?? null,
    setItem: (store: string, key: string, value: unknown) => stores.set(`${store}:${key}`, value),
    deleteItem: (store: string, key: string) => stores.delete(`${store}:${key}`),
  };
});
jest.mock('../src/contexts/audio-player-bootstrap', () => ({
  getOrCreatePlayer: jest.fn(),
  subscribeCastDevices: () => () => {},
  subscribeCastSessionEnd: () => () => {},
  subscribeCastSessionStart: () => () => {},
  subscribeCastState: () => () => {},
}));
jest.mock('react-native-track-player', () => ({
  __esModule: true,
  default: { getQueue: jest.fn(async () => []) },
}));
jest.mock('../src/utils/lyrics', () => ({ fetchTrackDataCached: jest.fn() }));
jest.mock('../src/utils/btCodec', () => ({ BtCodec: {}, getSongCodecParams: jest.fn() }));
jest.mock('../src/utils/usbAudio', () => ({ UsbAudio: {}, getSongUsbParams: jest.fn() }));
jest.mock('../src/utils/autoplay', () => ({ generateAutoplayQueue: jest.fn() }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let controls: ReturnType<typeof useAudioPlayer>;
let renderer: ReactTestRenderer | undefined;
const originalFetch = globalThis.fetch;
const song = { id: 'song-1', title: 'First song', coverArt: 'cover-1' } as SubsonicSong;
const setQueue = jest.fn(async (_tracks: { url: string }[], _index: number, _autoplay: boolean) => {});
const setAudioEnhancement = jest.fn(async () => {});
const stop = jest.fn(async () => {});
const clearNativeQueue = jest.fn(async () => {});

function Consumer() {
  controls = useAudioPlayer();
  return null;
}

beforeEach(async () => {
  jest.clearAllMocks();
  useOfflineDownloadStore.setState({ currentAccountKey: null, lists: {}, songs: {} });
  jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: true, isInternetReachable: true } as Awaited<ReturnType<typeof NetInfo.fetch>>);
  jest.mocked(RNFS.exists).mockResolvedValue(true);
  await subsonicService.clearCredentials();
  globalThis.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ 'subsonic-response': { status: 'ok' } }),
  })) as jest.Mock;
  jest.mocked(getOrCreatePlayer).mockResolvedValue({
    state: {
      playbackState: 'idle',
      currentTrack: null,
      queue: [],
      duration: 0,
      position: 0,
      repeatMode: 'off',
    },
    on: jest.fn(() => () => {}),
    setQueue,
    setAudioEnhancement,
    stop,
    clearQueue: clearNativeQueue,
  } as unknown as Awaited<ReturnType<typeof getOrCreatePlayer>>);
  await act(async () => {
    renderer = create(
      <AudioPlayerProvider>
        <Consumer />
      </AudioPlayerProvider>,
    );
  });
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  await subsonicService.clearCredentials();
  globalThis.fetch = originalFetch;
});

it.each(['playSong', 'shufflePlay'] as const)(
  '%s uses credentials saved after the player mounted, without a restart',
  async method => {
    expect(subsonicService.hasCredentials()).toBe(false);
    const result = await subsonicService.setCredentials('listener', 'password', 'https://music.example');
    expect(result.success).toBe(true);

    await act(async () => {
      if (method === 'playSong') await controls.playSong([song], 0);
      else await controls.shufflePlay([song]);
    });

    expect(setQueue).toHaveBeenCalledWith(
      [expect.objectContaining({
        id: song.id,
        url: subsonicService.generateStreamUrl(song.id),
        artwork: subsonicService.getCoverArtUrl(song.coverArt!),
      })],
      0,
      true,
    );
  },
);

it('uses updated server credentials for subsequent playback without remounting', async () => {
  await subsonicService.setCredentials('listener', 'password', 'https://music.example');
  await act(async () => controls.playSong([song], 0));
  setQueue.mockClear();

  await subsonicService.setCredentials('other-listener', 'new-password', 'https://other.example');
  await act(async () => controls.playSong([song], 0));

  expect(setQueue).toHaveBeenCalledWith(
    [expect.objectContaining({
      url: subsonicService.generateStreamUrl(song.id),
      artwork: subsonicService.getCoverArtUrl(song.coverArt!),
    })],
    0,
    true,
  );
  expect(setQueue.mock.calls[0][0][0].url).toContain('https://other.example/rest/stream?');
});

it('does not build a playable queue using cleared credentials', async () => {
  await subsonicService.setCredentials('listener', 'password', 'https://music.example');
  await act(async () => controls.playSong([song], 0));
  setQueue.mockClear();

  await subsonicService.clearCredentials();
  await act(async () => controls.playSong([song], 0));

  expect(setQueue).not.toHaveBeenCalled();
  expect(controls.error).toBeTruthy();
});

it.each(['playSong', 'shufflePlay'] as const)(
  'clearing a %s queue stops native playback and resets current song and persisted state',
  async method => {
    await subsonicService.setCredentials('listener', 'password', 'https://music.example');
    await act(async () => {
      if (method === 'playSong') await controls.playSong([song], 0);
      else await controls.shufflePlay([song]);
    });

    const player = await getOrCreatePlayer();
    const stateListener = jest.mocked(player.on).mock.calls.find(([event]) => event === 'stateChange')![1] as (
      state: typeof player.state,
    ) => void;
    const track = { id: song.id, title: song.title, url: subsonicService.generateStreamUrl(song.id)! };
    await act(async () => stateListener({
      ...player.state,
      playbackState: 'playing',
      currentTrack: track,
      queue: [track],
      position: 35,
      duration: 180,
    }));
    expect(controls.currentSong).toEqual(song);
    expect(controls.currentSongId).toBe(song.id);
    expect(controls.isPlaying).toBe(true);
    expect(controls.queue).toEqual([song]);

    await act(async () => controls.clearQueue());

    expect(stop).toHaveBeenCalledTimes(1);
    expect(clearNativeQueue).toHaveBeenCalledTimes(1);
    expect(stop.mock.invocationCallOrder[0]).toBeLessThan(clearNativeQueue.mock.invocationCallOrder[0]);
    expect(controls.currentSong).toBeNull();
    expect(controls.currentSongId).toBeNull();
    expect(controls.queue).toEqual([]);
    expect(controls.isPlaying).toBe(false);
    expect(controls.currentTime).toBe(0);
    expect(controls.duration).toBe(0);
    expect(controls.isSeekable).toBe(false);
    expect(getItem(STORES.SETTINGS, 'audio-player-queue')).toEqual([]);
    expect(getItem(STORES.SETTINGS, 'audio-player-shuffled-queue')).toEqual([]);
    expect(getItem(STORES.SETTINGS, 'audio-player-current-song-id')).toBeNull();
    expect(getItem(STORES.SETTINGS, 'audio-player-is-playing')).toBe(false);
  },
);

it.each(['playSong', 'shufflePlay'] as const)(
  '%s plays completed downloads from local files and skips remote tracks offline',
  async method => {
    await subsonicService.setCredentials('listener', 'password', 'https://music.example');
    useOfflineDownloadStore.setState({ currentAccountKey: 'offline-account' });
    const store = useOfflineDownloadStore.getState();
    store.registerList({ id: 'album-1', type: 'album', name: 'Downloaded album' }, [song]);
    store.markSongCompleted(song.id, 1024, '/mock/docs/downloaded.mp3');
    jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: false, isInternetReachable: false } as Awaited<ReturnType<typeof NetInfo.fetch>>);
    const tracks = [{ ...song, id: 'not-downloaded' }, song];

    await act(async () => {
      if (method === 'playSong') await controls.playSong(tracks, 1);
      else await controls.shufflePlay(tracks);
    });

    expect(setQueue).toHaveBeenCalledWith(
      [expect.objectContaining({ id: song.id, url: 'file:///mock/docs/downloaded.mp3' })],
      0,
      true,
    );
  },
);

it('does not queue a missing downloaded file when the internet is unreachable', async () => {
  await subsonicService.setCredentials('listener', 'password', 'https://music.example');
  useOfflineDownloadStore.setState({ currentAccountKey: 'offline-account' });
  const store = useOfflineDownloadStore.getState();
  store.registerList({ id: 'album-1', type: 'album', name: 'Downloaded album' }, [song]);
  store.markSongCompleted(song.id, 1024, '/mock/docs/missing.mp3');
  jest.mocked(RNFS.exists).mockResolvedValue(false);
  jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: true, isInternetReachable: false } as Awaited<ReturnType<typeof NetInfo.fetch>>);

  await act(async () => controls.playSong([song], 0));

  expect(setQueue).not.toHaveBeenCalled();
  expect(controls.error).toBe('No playable tracks available offline');
});


it('applies queued enhancement changes and restores the mode after bit-perfect bypass', async () => {
  expect(controls.enhancementEnabled).toBe(false);
  await act(async () => {
    await Promise.all([
      controls.updateSettings({ enhancementEnabled: true }),
      controls.updateSettings({ enhancementMode: 'strong' }),
      controls.updateSettings({ bitPerfectEnabled: true }),
    ]);
  });
  expect(setAudioEnhancement).toHaveBeenLastCalledWith({
    enabled: true, mode: 'strong', bitPerfect: true, lossyOnly: true,
  });
  await act(async () => controls.updateSettings({ bitPerfectEnabled: false }));
  expect(setAudioEnhancement).toHaveBeenLastCalledWith({
    enabled: true, mode: 'strong', bitPerfect: false, lossyOnly: true,
  });
  expect(getItem(STORES.SETTINGS, 'audio-player-enhancement-mode')).toBe('strong');
  expect(getItem(STORES.SETTINGS, 'audio-player-enhancement')).toBe(true);
  expect(setQueue).not.toHaveBeenCalled();
});
