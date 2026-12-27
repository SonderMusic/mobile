import { getAccountKey, getAudioFilePath, getArtworkFilePath, toLocalImageUri } from '../src/utils/offline-paths';
import { useOfflineDownloadStore } from '../src/stores/offline-downloads-store';
import { downloadManager } from '../src/services/download-manager';
import type { SubsonicSong } from '../src/types/subsonic';
import RNFS, { type DownloadResult } from 'react-native-fs';
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';

jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/mock/docs',
  exists: jest.fn().mockResolvedValue(true),
  mkdir: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
  moveFile: jest.fn().mockResolvedValue(undefined),
  stat: jest.fn().mockResolvedValue({ size: 1024000 }),
  downloadFile: jest.fn().mockReturnValue({
    jobId: 42,
    promise: Promise.resolve({ statusCode: 200 }),
  }),
  stopDownload: jest.fn(),
}));

jest.mock('@react-native-community/netinfo', () => ({
  fetch: jest.fn().mockResolvedValue({ isConnected: true, isInternetReachable: true, type: 'wifi' }),
  addEventListener: jest.fn().mockReturnValue(jest.fn()),
}));

jest.mock('../src/utils/storage', () => {
  const store = new Map<string, string>();
  return {
    storage: {
      set: jest.fn((key: string, val: string) => store.set(key, val)),
      getString: jest.fn((key: string) => store.get(key) || null),
      remove: jest.fn((key: string) => store.delete(key)),
    },
    STORES: { OFFLINE_DOWNLOADS: 'offline-downloads' },
    setItem: jest.fn((storeKey: string, key: string, val: unknown) => {
      store.set(`${storeKey}:${key}`, JSON.stringify(val));
    }),
    getItem: jest.fn((storeKey: string, key: string) => {
      const v = store.get(`${storeKey}:${key}`);
      return v ? JSON.parse(v) : null;
    }),
    deleteItem: jest.fn((storeKey: string, key: string) => {
      store.delete(`${storeKey}:${key}`);
    }),
  };
});

jest.mock('../src/utils/subsonic', () => ({
  __esModule: true,
  default: {
    generateStreamUrl: jest.fn((id: string) => `http://example.com/stream/${id}`),
    getCoverArtUrl: jest.fn((id: string) => `http://example.com/cover/${id}`),
  },
}));

const mockSongA: SubsonicSong = {
  id: 'song-1',
  parent: 'album-1',
  isDir: false,
  title: 'Song One',
  album: 'Album One',
  artist: 'Artist One',
  track: 1,
  year: 2026,
  coverArt: 'cover-1',
  size: 5000000,
  contentType: 'audio/mp3',
  suffix: 'mp3',
  duration: 180,
  bitRate: 320,
  path: '/music/song1.mp3',
  discNumber: 1,
  created: '2026-01-01',
  albumId: 'album-1',
  artistId: 'artist-1',
  type: 'music',
  mediaType: 'song',
  bpm: 120,
  comment: '',
  sortName: 'Song One',
  musicBrainzId: '',
  isrc: [],
  genres: [],
  replayGain: {},
  channelCount: 2,
  samplingRate: 44100,
  bitDepth: 16,
  moods: [],
  artists: [{ id: 'artist-1', name: 'Artist One' }],
  displayArtist: 'Artist One',
  albumArtists: [],
  displayAlbumArtist: '',
  contributors: [],
  displayComposer: '',
  explicitStatus: 'clean',
};

const mockSongB: SubsonicSong = {
  ...mockSongA,
  id: 'song-2',
  title: 'Song Two',
  track: 2,
};

const networkListener = jest.mocked(NetInfo.addEventListener).mock.calls[0][0];

function setNetwork(type: 'wifi' | 'cellular' | 'none', reachable = type !== 'none') {
  networkListener({
    type,
    isConnected: type !== 'none',
    isInternetReachable: reachable,
  } as NetInfoState);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushAsyncWork() {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

describe('Offline Downloads Subsystem', () => {
  const accountKey = getAccountKey('https://music.example.com', 'alice');

  beforeEach(async () => {
    downloadManager.cancelAllForAccount(accountKey);
    await flushAsyncWork();
    jest.clearAllMocks();
    jest.mocked(RNFS.exists).mockReset().mockResolvedValue(true);
    jest.mocked(RNFS.downloadFile).mockReset().mockReturnValue({
      jobId: 42,
      promise: Promise.resolve({ jobId: 42, statusCode: 200, bytesWritten: 1024000 }),
    });
    useOfflineDownloadStore.getState().clearAccountDownloads(accountKey);
    useOfflineDownloadStore.getState().initializeForAccount(accountKey);
    useOfflineDownloadStore.getState().setCellularAllowed(false);
    setNetwork('wifi');
  });

  describe('Account Key & Paths', () => {
    it('generates consistent deterministic account keys', () => {
      const key1 = getAccountKey('https://music.example.com/', 'alice');
      const key2 = getAccountKey('https://music.example.com', 'alice');
      const keyOther = getAccountKey('https://music.example.com', 'bob');

      expect(key1).toBe(key2);
      expect(key1).not.toBe(keyOther);
      expect(key1).toContain('alice');
    });

    it('generates expected audio and artwork file paths within the account folder', () => {
      const audioPath = getAudioFilePath(accountKey, 'song-1');
      const artPath = getArtworkFilePath(accountKey, 'cover-1');

      expect(audioPath).toBe(`/mock/docs/offline_music/${accountKey}/audio/song-1.mp3`);
      expect(artPath).toBe(`/mock/docs/offline_music/${accountKey}/artwork/cover-1.jpg`);
    });
  });

  describe('Store: List Registration, Deduplication & Reference Counting', () => {
    it('registers an album and tracks its songs', () => {
      useOfflineDownloadStore.getState().registerList(
        { id: 'album-1', type: 'album', name: 'Album One', coverArtId: 'cover-1' },
        [mockSongA, mockSongB],
      );

      const list = useOfflineDownloadStore.getState().getList('album-1');
      expect(list).toBeDefined();
      expect(list?.songIds).toEqual(['song-1', 'song-2']);
      expect(list?.totalCount).toBe(2);

      const song1 = useOfflineDownloadStore.getState().getSong('song-1');
      expect(song1).toBeDefined();
      expect(song1?.referencedBy).toEqual(['album-1']);
    });

    it('deduplicates songs referenced across multiple collections', () => {
      // Register Album One containing song-1 and song-2
      useOfflineDownloadStore.getState().registerList(
        { id: 'album-1', type: 'album', name: 'Album One' },
        [mockSongA, mockSongB],
      );

      // Register Liked Songs containing song-1
      useOfflineDownloadStore.getState().registerList(
        { id: 'liked-songs', type: 'liked-songs', name: 'Liked Songs' },
        [mockSongA],
      );

      const song1 = useOfflineDownloadStore.getState().getSong('song-1');
      expect(song1?.referencedBy).toEqual(['album-1', 'liked-songs']);

      // Mark song-1 completed
      useOfflineDownloadStore.getState().markSongCompleted('song-1', 5000000, song1!.filePath);

      // Remove Album One: song-1 should NOT be unreferenced because liked-songs still needs it
      const { unreferencedFiles } = useOfflineDownloadStore.getState().removeList('album-1');
      expect(unreferencedFiles.map(f => f.audio)).not.toContain(song1!.filePath);

      const remainingSong1 = useOfflineDownloadStore.getState().getSong('song-1');
      expect(remainingSong1).toBeDefined();
      expect(remainingSong1?.referencedBy).toEqual(['liked-songs']);

      // Remove Liked Songs: now song-1 has 0 references and should be returned for file deletion
      const { unreferencedFiles: finalFiles } = useOfflineDownloadStore.getState().removeList('liked-songs');
      expect(finalFiles.map(f => f.audio)).toContain(song1!.filePath);
      expect(useOfflineDownloadStore.getState().getSong('song-1')).toBeUndefined();
    });

    it('syncs playlist tracks, adding new tracks and unreferencing deleted tracks', () => {
      useOfflineDownloadStore.getState().registerList(
        { id: 'playlist-1', type: 'playlist', name: 'My Playlist' },
        [mockSongA],
      );

      const mockSongC: SubsonicSong = { ...mockSongA, id: 'song-3', title: 'Song Three' };

      // Sync playlist: song-1 was removed, song-3 was added
      const { newSongIds, unreferencedSongPaths } = useOfflineDownloadStore.getState().syncListSongs(
        'playlist-1',
        [mockSongC],
      );

      expect(newSongIds).toEqual(['song-3']);
      expect(unreferencedSongPaths).toContain(mockSongA.id.length > 0 ? getAudioFilePath(accountKey, 'song-1') : '');
      expect(useOfflineDownloadStore.getState().getSong('song-1')).toBeUndefined();
      expect(useOfflineDownloadStore.getState().getSong('song-3')).toBeDefined();
    });

    it('keeps live progress out of the songs map and throttles updates', () => {
      const store = useOfflineDownloadStore.getState();
      store.registerList(
        { id: 'album-1', type: 'album', name: 'Album One' },
        [mockSongA],
      );
      store.updateSongProgress('song-1', 0, mockSongA.size, 'downloading');

      const songsBefore = useOfflineDownloadStore.getState().songs;
      const songBefore = songsBefore['song-1'];

      useOfflineDownloadStore.getState().updateSongProgress(
        'song-1',
        0.5,
        undefined,
        'downloading',
      );
      useOfflineDownloadStore.getState().updateSongProgress(
        'song-1',
        0.75,
        undefined,
        'downloading',
      );

      const stateAfter = useOfflineDownloadStore.getState();
      // Streaming bytes must not replace the songs map or rewrite fileSize.
      expect(stateAfter.songs).toBe(songsBefore);
      expect(stateAfter.songs['song-1']).toBe(songBefore);
      expect(stateAfter.songs['song-1'].fileSize).toBe(mockSongA.size);
      expect(stateAfter.downloadProgress['song-1']).toBe(0.5);

      // A real status change still lands in the persisted song record.
      useOfflineDownloadStore.getState().updateSongProgress(
        'song-1',
        0.5,
        undefined,
        'paused',
      );
      expect(useOfflineDownloadStore.getState().songs['song-1'].status).toBe(
        'paused',
      );
      expect(useOfflineDownloadStore.getState().songs['song-1'].progress).toBe(
        0.5,
      );
    });

    it('updates list counters incrementally as songs complete', () => {
      useOfflineDownloadStore.getState().registerList(
        { id: 'album-1', type: 'album', name: 'Album One' },
        [mockSongA, mockSongB],
      );

      useOfflineDownloadStore.getState().markSongCompleted(
        'song-1',
        1000,
        getAudioFilePath(accountKey, 'song-1'),
      );

      let list = useOfflineDownloadStore.getState().getList('album-1');
      expect(list?.downloadedCount).toBe(1);
      expect(list?.totalBytes).toBe(1000);
      expect(list?.status).toBe('pending');

      useOfflineDownloadStore.getState().markSongCompleted(
        'song-2',
        2000,
        getAudioFilePath(accountKey, 'song-2'),
      );

      list = useOfflineDownloadStore.getState().getList('album-1');
      expect(list?.downloadedCount).toBe(2);
      expect(list?.totalBytes).toBe(3000);
      expect(list?.status).toBe('completed');
    });

    it('normalizes interrupted downloads when an account is restored', () => {
      const store = useOfflineDownloadStore.getState();
      store.registerList(
        { id: 'album-1', type: 'album', name: 'Album One' },
        [mockSongA, mockSongB],
      );
      store.markSongCompleted(
        'song-1',
        1000,
        getAudioFilePath(accountKey, 'song-1'),
      );

      // A transfer that was in flight when the app was killed.
      store.updateSongProgress('song-2', 0.4, undefined, 'downloading');
      store.updateListStatus('album-1', 'downloading');

      useOfflineDownloadStore.getState().initializeForAccount(accountKey);

      const restoredSong = useOfflineDownloadStore.getState().getSong('song-2');
      expect(restoredSong?.status).toBe('paused');
      expect(restoredSong?.progress).toBe(0);

      const list = useOfflineDownloadStore.getState().getList('album-1');
      expect(list?.status).toBe('paused');
      expect(list?.downloadedCount).toBe(1);
      expect(list?.totalBytes).toBe(1000);
      expect(list?.totalCount).toBe(2);
    });
  });

  describe('Download Manager Operations', () => {
    it('downloads list songs and marks them completed upon success', async () => {
      await downloadManager.downloadList(
        { id: 'album-1', type: 'album', name: 'Album One', coverArtId: 'cover-1' },
        [mockSongA],
      );
      await downloadManager.waitForQueue();

      // Verify downloadFile called
      expect(RNFS.downloadFile).toHaveBeenCalled();
      expect(RNFS.moveFile).toHaveBeenCalled();

      const song = useOfflineDownloadStore.getState().getSong('song-1');
      expect(song?.status).toBe('completed');
      expect(song?.fileSize).toBe(1024000);

      const list = useOfflineDownloadStore.getState().getList('album-1');
      expect(list?.status).toBe('completed');
    });

    it('pauses active and queued songs without errors and resumes after stop cleanup', async () => {
      const first = deferred<DownloadResult>();
      const second = deferred<DownloadResult>();
      jest.mocked(RNFS.downloadFile)
        .mockReturnValueOnce({ jobId: 1, promise: first.promise })
        .mockReturnValueOnce({ jobId: 2, promise: second.promise });
      const thirdSong = { ...mockSongA, id: 'song-3' };
      await downloadManager.downloadList(
        { id: 'album-1', type: 'album', name: 'Album One' },
        [mockSongA, mockSongB, thirdSong],
      );
      await flushAsyncWork();
      expect(RNFS.downloadFile).toHaveBeenCalledTimes(2);
      const options = jest.mocked(RNFS.downloadFile).mock.calls[0][0];

      let idle = false;
      const waiting = downloadManager.waitForQueue().then(() => { idle = true; });

      setNetwork('none');
      setNetwork('none');
      expect(RNFS.stopDownload).toHaveBeenCalledTimes(2);
      expect(RNFS.stopDownload).toHaveBeenCalledWith(1);
      expect(RNFS.stopDownload).toHaveBeenCalledWith(2);
      expect(useOfflineDownloadStore.getState().getList('album-1')?.status).toBe('paused');
      for (const song of [mockSongA, mockSongB, thirdSong]) {
        expect(useOfflineDownloadStore.getState().getSong(song.id)?.status).toBe('paused');
      }
      options.begin?.({ jobId: 1, statusCode: 200, contentLength: 100, headers: {} });
      options.progress?.({ jobId: 1, contentLength: 100, bytesWritten: 50 });
      expect(useOfflineDownloadStore.getState().getSong(mockSongA.id)?.status).toBe('paused');

      // Connectivity can return before the native stopped promises settle.
      setNetwork('wifi');
      expect(RNFS.downloadFile).toHaveBeenCalledTimes(2);
      first.reject(new Error('Download aborted'));
      second.resolve({ jobId: 2, statusCode: 200, bytesWritten: 100 });
      await waiting;
      expect(idle).toBe(true);
      for (const song of [mockSongA, mockSongB, thirdSong]) {
        expect(useOfflineDownloadStore.getState().getSong(song.id)?.error).toBeUndefined();
      }
      expect(RNFS.downloadFile).toHaveBeenCalledTimes(5);
      expect(RNFS.moveFile).toHaveBeenCalledTimes(3);
      expect(useOfflineDownloadStore.getState().getList('album-1')?.status).toBe('completed');

    });

    it('does not start a native download when connectivity is lost during async preparation', async () => {
      const preparation = deferred<boolean>();
      const tmpPath = `${getAudioFilePath(accountKey, mockSongA.id)}.tmp`;
      jest.mocked(RNFS.exists).mockImplementation(path =>
        path === tmpPath ? preparation.promise : Promise.resolve(true),
      );
      await downloadManager.downloadList(
        { id: 'album-1', type: 'album', name: 'Album One' }, [mockSongA],
      );
      await flushAsyncWork();
      expect(RNFS.exists).toHaveBeenCalledWith(tmpPath);
      setNetwork('none');
      preparation.resolve(false);
      await flushAsyncWork();
      expect(RNFS.downloadFile).not.toHaveBeenCalled();
      expect(RNFS.stopDownload).not.toHaveBeenCalled();
      expect(useOfflineDownloadStore.getState().getSong(mockSongA.id)?.status).toBe('paused');

      setNetwork('wifi');
      await downloadManager.waitForQueue();
      expect(RNFS.downloadFile).toHaveBeenCalledTimes(1);
      expect(useOfflineDownloadStore.getState().getSong(mockSongA.id)?.status).toBe('completed');
    });

    it('keeps a paused queue pending until connectivity returns', async () => {
      const transfer = deferred<DownloadResult>();
      jest.mocked(RNFS.downloadFile).mockReturnValueOnce({ jobId: 1, promise: transfer.promise });
      await downloadManager.downloadList(
        { id: 'album-1', type: 'album', name: 'Album One' }, [mockSongA],
      );
      await flushAsyncWork();
      setNetwork('wifi', false);
      transfer.reject(new Error('Network lost'));
      await flushAsyncWork();
      let idle = false;
      const waiting = downloadManager.waitForQueue().then(() => { idle = true; });
      await flushAsyncWork();
      expect(idle).toBe(false);
      expect(RNFS.downloadFile).toHaveBeenCalledTimes(1);
      expect(useOfflineDownloadStore.getState().getSong(mockSongA.id)?.error).toBeUndefined();
      setNetwork('wifi');
      await waiting;
      expect(useOfflineDownloadStore.getState().getSong(mockSongA.id)?.status).toBe('completed');
    });

    it('pauses on disallowed cellular and resumes when the cellular setting is enabled', async () => {
      const transfer = deferred<DownloadResult>();
      jest.mocked(RNFS.downloadFile).mockReturnValueOnce({ jobId: 1, promise: transfer.promise });
      await downloadManager.downloadList(
        { id: 'album-1', type: 'album', name: 'Album One' }, [mockSongA],
      );
      await flushAsyncWork();
      setNetwork('cellular');
      transfer.reject(new Error('Download aborted'));
      await flushAsyncWork();
      expect(useOfflineDownloadStore.getState().getSong(mockSongA.id)?.status).toBe('paused');
      expect(RNFS.downloadFile).toHaveBeenCalledTimes(1);
      useOfflineDownloadStore.getState().setCellularAllowed(true);
      await downloadManager.waitForQueue();
      expect(useOfflineDownloadStore.getState().getSong(mockSongA.id)?.status).toBe('completed');
    });

    it('does not resume cancelled paused jobs', async () => {
      const transfer = deferred<DownloadResult>();
      jest.mocked(RNFS.downloadFile).mockReturnValueOnce({ jobId: 1, promise: transfer.promise });
      await downloadManager.downloadList(
        { id: 'album-1', type: 'album', name: 'Album One' }, [mockSongA],
      );
      await flushAsyncWork();
      setNetwork('none');
      downloadManager.cancelAllForAccount(accountKey);
      transfer.reject(new Error('Download aborted'));
      await downloadManager.waitForQueue();
      setNetwork('wifi');
      await flushAsyncWork();
      expect(RNFS.downloadFile).toHaveBeenCalledTimes(1);
      expect(useOfflineDownloadStore.getState().getSong(mockSongA.id)?.error).toBeUndefined();
    });

    it('ignores old-account callbacks and completions after switching accounts while paused', async () => {
      const transfer = deferred<DownloadResult>();
      jest.mocked(RNFS.downloadFile).mockReturnValueOnce({ jobId: 1, promise: transfer.promise });
      await downloadManager.downloadList(
        { id: 'album-1', type: 'album', name: 'Album One' }, [mockSongA, mockSongB],
      );
      await flushAsyncWork();
      const options = jest.mocked(RNFS.downloadFile).mock.calls[0][0];
      setNetwork('none');
      const otherAccount = getAccountKey('https://music.example.com', 'bob');
      useOfflineDownloadStore.getState().clearAccountDownloads(otherAccount);
      useOfflineDownloadStore.getState().initializeForAccount(otherAccount);
      useOfflineDownloadStore.getState().registerList(
        { id: 'album-1', type: 'album', name: 'Other Album' }, [mockSongA],
      );
      options.progress?.({ jobId: 1, contentLength: 100, bytesWritten: 50 });
      transfer.resolve({ jobId: 1, statusCode: 200, bytesWritten: 100 });
      setNetwork('wifi');
      await downloadManager.waitForQueue();
      expect(RNFS.downloadFile).toHaveBeenCalledTimes(2);
      const song = useOfflineDownloadStore.getState().getSong(mockSongA.id);
      expect(song?.status).toBe('pending');
      expect(song?.filePath).toBe(getAudioFilePath(otherAccount, mockSongA.id));
      expect(song?.error).toBeUndefined();
      useOfflineDownloadStore.getState().initializeForAccount(accountKey);
    });

    it('does not start a prepared job after cancellation or an account switch', async () => {
      const preparation = deferred<boolean>();
      const tmpPath = `${getAudioFilePath(accountKey, mockSongA.id)}.tmp`;
      jest.mocked(RNFS.exists).mockImplementation(path =>
        path === tmpPath ? preparation.promise : Promise.resolve(true),
      );
      await downloadManager.downloadList(
        { id: 'album-1', type: 'album', name: 'Album One' }, [mockSongA],
      );
      await flushAsyncWork();
      downloadManager.cancelAllForAccount(accountKey);
      useOfflineDownloadStore.getState().initializeForAccount(null);
      preparation.resolve(false);
      await downloadManager.waitForQueue();
      expect(RNFS.downloadFile).not.toHaveBeenCalled();
      expect(useOfflineDownloadStore.getState().songs).toEqual({});
    });

    it('downloads the same song ID for a new account while the old stopped job settles', async () => {
      const oldTransfer = deferred<DownloadResult>();
      jest.mocked(RNFS.downloadFile).mockReturnValueOnce({ jobId: 1, promise: oldTransfer.promise });
      await downloadManager.downloadList(
        { id: 'album-1', type: 'album', name: 'Album One' }, [mockSongA],
      );
      await flushAsyncWork();
      const otherAccount = getAccountKey('https://music.example.com', 'bob');
      useOfflineDownloadStore.getState().clearAccountDownloads(otherAccount);
      useOfflineDownloadStore.getState().initializeForAccount(otherAccount);
      await downloadManager.downloadList(
        { id: 'album-1', type: 'album', name: 'Other Album' }, [mockSongA],
      );
      await flushAsyncWork();
      expect(RNFS.downloadFile).toHaveBeenCalledTimes(2);
      expect(RNFS.stopDownload).toHaveBeenCalledWith(1);
      oldTransfer.reject(new Error('Old account cancelled'));
      await downloadManager.waitForQueue();
      const song = useOfflineDownloadStore.getState().getSong(mockSongA.id);
      expect(song?.status).toBe('completed');
      expect(song?.filePath).toBe(getAudioFilePath(otherAccount, mockSongA.id));
      expect(song?.error).toBeUndefined();
      useOfflineDownloadStore.getState().initializeForAccount(accountKey);
    });

    it('queues requests made offline and starts them on connectivity return', async () => {
      setNetwork('none');
      await downloadManager.downloadList(
        { id: 'album-1', type: 'album', name: 'Album One' }, [mockSongA],
      );
      await flushAsyncWork();
      expect(RNFS.downloadFile).not.toHaveBeenCalled();
      expect(useOfflineDownloadStore.getState().getSong(mockSongA.id)?.status).toBe('paused');
      setNetwork('wifi');
      await downloadManager.waitForQueue();
      expect(useOfflineDownloadStore.getState().getList('album-1')?.status).toBe('completed');
    });

    it('still marks genuine download failures as errors while connected', async () => {
      jest.mocked(RNFS.downloadFile).mockReturnValueOnce({
        jobId: 1,
        promise: Promise.resolve({ jobId: 1, statusCode: 500, bytesWritten: 0 }),
      });
      await downloadManager.downloadList(
        { id: 'album-1', type: 'album', name: 'Album One' }, [mockSongA],
      );
      await downloadManager.waitForQueue();
      expect(useOfflineDownloadStore.getState().getSong(mockSongA.id)?.status).toBe('error');
      expect(useOfflineDownloadStore.getState().getSong(mockSongA.id)?.error)
        .toBe('Download failed with status 500');
    });

    it('resumes downloads that were paused before a restart', async () => {
      useOfflineDownloadStore.getState().registerList(
        { id: 'album-1', type: 'album', name: 'Album One' },
        [mockSongA],
      );
      useOfflineDownloadStore.getState().updateSongProgress(
        'song-1',
        0.4,
        undefined,
        'paused',
      );

      downloadManager.resumeInterruptedDownloads(accountKey);
      await downloadManager.waitForQueue();

      expect(RNFS.downloadFile).toHaveBeenCalledTimes(1);
      expect(useOfflineDownloadStore.getState().getSong('song-1')?.status).toBe(
        'completed',
      );
      expect(useOfflineDownloadStore.getState().getList('album-1')?.status).toBe(
        'completed',
      );
    });

    it('does not resume downloads for a different account', () => {
      useOfflineDownloadStore.getState().registerList(
        { id: 'album-1', type: 'album', name: 'Album One' },
        [mockSongA],
      );
      useOfflineDownloadStore.getState().updateSongProgress(
        'song-1',
        0.4,
        undefined,
        'paused',
      );

      downloadManager.resumeInterruptedDownloads('someone-else');

      expect(RNFS.downloadFile).not.toHaveBeenCalled();
    });

    it('removes list files from disk on removeList', async () => {
      useOfflineDownloadStore.getState().registerList(
        { id: 'album-1', type: 'album', name: 'Album One' },
        [mockSongA],
      );

      await downloadManager.removeList('album-1');

      expect(RNFS.unlink).toHaveBeenCalledWith(getAudioFilePath(accountKey, 'song-1'));
      expect(useOfflineDownloadStore.getState().getList('album-1')).toBeUndefined();
    });

    it('clears all offline files and resets state on clearAccount', async () => {
      useOfflineDownloadStore.getState().registerList(
        { id: 'album-1', type: 'album', name: 'Album One' },
        [mockSongA],
      );

      await downloadManager.clearAccount(accountKey);

      expect(RNFS.unlink).toHaveBeenCalledWith(`/mock/docs/offline_music/${accountKey}`);
      expect(useOfflineDownloadStore.getState().currentAccountKey).toBeNull();
      expect(useOfflineDownloadStore.getState().lists).toEqual({});
      expect(useOfflineDownloadStore.getState().songs).toEqual({});
    });
  });

  describe('Cover Art & Artwork Resolution', () => {
    it('normalizes local image paths to include file:// scheme on all platforms', () => {
      expect(toLocalImageUri(null)).toBeNull();
      expect(toLocalImageUri(undefined)).toBeNull();
      expect(toLocalImageUri('/data/user/0/art.jpg')).toBe('file:///data/user/0/art.jpg');
      expect(toLocalImageUri('file:///data/user/0/art.jpg')).toBe('file:///data/user/0/art.jpg');
    });

    it('stops active artwork downloads on network loss and ignores their late success', async () => {
      const artwork = deferred<DownloadResult>();
      const artPath = getArtworkFilePath(accountKey, 'art-123');
      jest.mocked(RNFS.exists).mockImplementation(path => Promise.resolve(path !== artPath));
      jest.mocked(RNFS.downloadFile).mockReturnValueOnce({ jobId: 7, promise: artwork.promise });
      const result = downloadManager.downloadArtwork(accountKey, 'art-123');
      await flushAsyncWork();
      expect(RNFS.downloadFile).toHaveBeenCalledTimes(1);
      setNetwork('none');
      expect(RNFS.stopDownload).toHaveBeenCalledWith(7);
      setNetwork('wifi');
      await expect(downloadManager.downloadArtwork(accountKey, 'art-123')).resolves.toBeUndefined();
      expect(RNFS.downloadFile).toHaveBeenCalledTimes(1);
      artwork.resolve({ jobId: 7, statusCode: 200, bytesWritten: 100 });
      await expect(result).resolves.toBeUndefined();
      expect(RNFS.moveFile).not.toHaveBeenCalled();
      expect(RNFS.unlink).toHaveBeenCalledWith(`${artPath}.tmp`);
    });

    it('does not start artwork downloads if connectivity is lost during preparation', async () => {
      const preparation = deferred<boolean>();
      const artPath = getArtworkFilePath(accountKey, 'art-123');
      jest.mocked(RNFS.exists).mockImplementation(path =>
        path === artPath ? preparation.promise : Promise.resolve(true),
      );
      const result = downloadManager.downloadArtwork(accountKey, 'art-123');
      await flushAsyncWork();
      setNetwork('none');
      setNetwork('wifi');
      preparation.resolve(false);
      await expect(result).resolves.toBeUndefined();
      expect(RNFS.downloadFile).not.toHaveBeenCalled();
    });

    it('resolves offline artwork for downloaded list', async () => {
      useOfflineDownloadStore.getState().registerList(
        { id: 'album-cover-test', type: 'album', name: 'Cover Album', coverArtId: 'art-123' },
        [mockSongA],
      );

      const artPath = getArtworkFilePath(accountKey, 'art-123');
      useOfflineDownloadStore.getState().setListArtworkPath('album-cover-test', artPath);

      const resolved = await downloadManager.resolveArtworkUri({
        listId: 'album-cover-test',
        coverArtId: 'art-123',
      });

      expect(resolved).toBe(`file://${artPath}`);
    });

    it('probes artwork candidates concurrently and keeps priority order', async () => {
      useOfflineDownloadStore.getState().registerList(
        { id: 'album-cover-test', type: 'album', name: 'Cover Album' },
        [mockSongA],
      );

      const listArtPath = getArtworkFilePath(accountKey, 'album-cover-test');
      const coverPath = getArtworkFilePath(accountKey, 'art-123');
      useOfflineDownloadStore
        .getState()
        .setListArtworkPath('album-cover-test', listArtPath);

      jest.mocked(RNFS.exists).mockImplementation(async path => path === coverPath);

      const resolved = await downloadManager.resolveArtworkUri({
        listId: 'album-cover-test',
        coverArtId: 'art-123',
      });

      expect(resolved).toBe(`file://${coverPath}`);
      // Both candidates are probed, and the earlier one that exists wins.
      expect(RNFS.exists).toHaveBeenCalledWith(listArtPath);
      expect(RNFS.exists).toHaveBeenCalledWith(coverPath);
    });
  });

  describe('Cellular Settings Toggle', () => {
    it('updates cellular setting and persists it', () => {
      expect(useOfflineDownloadStore.getState().settings.cellularAllowed).toBe(false);

      useOfflineDownloadStore.getState().setCellularAllowed(true);
      expect(useOfflineDownloadStore.getState().settings.cellularAllowed).toBe(true);

      useOfflineDownloadStore.getState().setCellularAllowed(false);
      expect(useOfflineDownloadStore.getState().settings.cellularAllowed).toBe(false);
    });
  });
});
