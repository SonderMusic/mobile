import { create } from 'zustand';
import { getItem, setItem, deleteItem, STORES } from '../utils/storage';
import type { SubsonicSong } from '../types/subsonic';
import type {
  DownloadedList,
  DownloadedSong,
  DownloadListType,
  DownloadStatus,
  OfflineDownloadSettings,
  OfflineStorageUsage,
} from '../types/offline-downloads';
import {
  getAudioFilePath,
  getArtworkFilePath,
} from '../utils/offline-paths';

interface OfflineDownloadState {
  currentAccountKey: string | null;
  lists: Record<string, DownloadedList>;
  songs: Record<string, DownloadedSong>;
  /** Live transfer progress (0-1) kept out of `songs` to avoid re-renders. */
  downloadProgress: Record<string, number>;
  settings: OfflineDownloadSettings;
  isInitialized: boolean;

  // Actions
  initializeForAccount: (accountKey: string | null) => void;
  registerList: (
    listInfo: {
      id: string;
      type: DownloadListType;
      name: string;
      artistOrOwner?: string;
      coverArtId?: string;
    },
    songs: SubsonicSong[],
  ) => { unreferencedSongPaths: string[] };
  syncListSongs: (
    listId: string,
    songs: SubsonicSong[],
  ) => { newSongIds: string[]; unreferencedSongPaths: string[] };
  removeList: (listId: string) => { unreferencedFiles: { audio: string; artwork?: string }[] };
  updateSongProgress: (
    songId: string,
    progress: number,
    fileSize?: number,
    status?: DownloadStatus,
  ) => void;
  markSongCompleted: (
    songId: string,
    fileSize: number,
    filePath: string,
    artworkPath?: string,
  ) => void;
  markSongError: (songId: string, error: string) => void;
  updateListStatus: (listId: string, status: DownloadStatus) => void;
  setListArtworkPath: (listId: string, artworkPath: string) => void;
  clearAccountDownloads: (accountKey: string) => void;
  setCellularAllowed: (allowed: boolean) => void;

  // Getters / Selectors
  getList: (listId: string) => DownloadedList | undefined;
  getSong: (songId: string) => DownloadedSong | undefined;
  isSongDownloaded: (songId: string) => boolean;
  isListDownloaded: (listId: string) => boolean;
  getListStatus: (listId: string) => DownloadStatus;
  getStorageUsage: () => OfflineStorageUsage;
}

const SETTINGS_KEY = 'offline-downloads-settings';

// Progress events arrive many times per second per active download. Writing the
// entire library to MMKV on each event (JSON.stringify + synchronous storage
// write) blocks the JS thread, and re-rendering every subscriber that often
// makes the UI stutter. Throttle the store update and coalesce persistence.
const PROGRESS_UPDATE_INTERVAL_MS = 400;
const PROGRESS_PERSIST_DELAY_MS = 800;

const lastProgressUpdateAt = new Map<string, number>();
let progressPersistTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPersistAccount: string | null = null;

function getAccountStorageKey(accountKey: string): string {
  return `account-data-${accountKey}`;
}

function persistSnapshot(
  accountKey: string,
  lists: Record<string, DownloadedList>,
  songs: Record<string, DownloadedSong>,
): void {
  setItem(STORES.OFFLINE_DOWNLOADS, getAccountStorageKey(accountKey), {
    lists,
    songs,
  });
}

function cancelPendingProgressPersist(): void {
  if (progressPersistTimer) {
    clearTimeout(progressPersistTimer);
  }
  progressPersistTimer = null;
  pendingPersistAccount = null;
}

/** Persists structural changes immediately, superseding any queued progress save. */
function persistNow(
  accountKey: string,
  lists: Record<string, DownloadedList>,
  songs: Record<string, DownloadedSong>,
): void {
  cancelPendingProgressPersist();
  persistSnapshot(accountKey, lists, songs);
}

/**
 * Coalesces frequent progress saves into one trailing write. The latest store
 * state is read when the timer fires, so intermediate progress updates are
 * never serialized.
 */
function scheduleProgressPersist(accountKey: string): void {
  pendingPersistAccount = accountKey;
  if (progressPersistTimer) return;

  progressPersistTimer = setTimeout(() => {
    progressPersistTimer = null;
    const key = pendingPersistAccount;
    pendingPersistAccount = null;
    if (!key) return;

    const state = useOfflineDownloadStore.getState();
    if (state.currentAccountKey !== key) return;
    persistSnapshot(key, state.lists, state.songs);
  }, PROGRESS_PERSIST_DELAY_MS);
  // Keep Jest and any Node-based tooling from being held open by the timer.
  (progressPersistTimer as { unref?: () => void }).unref?.();
}

/**
 * A JS restart kills every transfer, but the persisted snapshot can still say
 * `downloading`/`pending`. Normalize those records when the account loads and
 * recompute each list's counters from the songs it actually references, so a
 * killed session never leaves a download spinning or reporting stale totals.
 */
function reconcileDownloadState(
  lists: Record<string, DownloadedList>,
  songs: Record<string, DownloadedSong>,
): {
  lists: Record<string, DownloadedList>;
  songs: Record<string, DownloadedSong>;
  changed: boolean;
} {
  let changed = false;

  const nextSongs: Record<string, DownloadedSong> = { ...songs };
  for (const [songId, song] of Object.entries(nextSongs)) {
    if (song.status === 'downloading' || song.status === 'pending') {
      // Partial bytes are discarded on retry, so the progress is reset too.
      nextSongs[songId] = { ...song, status: 'paused', progress: 0 };
      changed = true;
    }
  }

  const now = Date.now();
  const nextLists: Record<string, DownloadedList> = { ...lists };

  for (const [listId, list] of Object.entries(nextLists)) {
    let completedCount = 0;
    let totalBytes = 0;
    for (const songId of list.songIds) {
      const song = nextSongs[songId];
      if (song?.status === 'completed') {
        completedCount++;
        totalBytes += song.fileSize;
      }
    }

    const totalCount = list.songIds.length;
    let status = list.status;
    if (list.status === 'downloading' || list.status === 'pending') {
      status = totalCount > 0 && completedCount === totalCount ? 'completed' : 'paused';
    } else if (list.status === 'completed' && completedCount < totalCount) {
      // A track went missing or failed, so the collection is no longer fully offline.
      status = 'paused';
    }

    if (
      completedCount !== list.downloadedCount ||
      totalBytes !== list.totalBytes ||
      totalCount !== list.totalCount ||
      status !== list.status
    ) {
      nextLists[listId] = {
        ...list,
        status,
        downloadedCount: completedCount,
        totalCount,
        totalBytes,
        updatedAt: now,
      };
      changed = true;
    }
  }

  return { lists: nextLists, songs: nextSongs, changed };
}

export const useOfflineDownloadStore = create<OfflineDownloadState>((set, get) => ({
  currentAccountKey: null,
  lists: {},
  songs: {},
  downloadProgress: {},
  settings: {
    cellularAllowed: false,
  },
  isInitialized: false,

  initializeForAccount: (accountKey: string | null) => {
    // A queued progress save belongs to the account being replaced.
    cancelPendingProgressPersist();
    // Load general settings
    const storedSettings = getItem<OfflineDownloadSettings>(
      STORES.OFFLINE_DOWNLOADS,
      SETTINGS_KEY,
    );
    const settings: OfflineDownloadSettings = storedSettings ?? { cellularAllowed: false };

    if (!accountKey) {
      set({
        currentAccountKey: null,
        lists: {},
        songs: {},
        downloadProgress: {},
        settings,
        isInitialized: true,
      });
      return;
    }

    // Load account-specific lists and songs
    const storedData = getItem<{
      lists: Record<string, DownloadedList>;
      songs: Record<string, DownloadedSong>;
    }>(STORES.OFFLINE_DOWNLOADS, getAccountStorageKey(accountKey));

    const reconciled = reconcileDownloadState(
      storedData?.lists ?? {},
      storedData?.songs ?? {},
    );

    set({
      currentAccountKey: accountKey,
      lists: reconciled.lists,
      songs: reconciled.songs,
      downloadProgress: {},
      settings,
      isInitialized: true,
    });

    if (reconciled.changed) {
      persistSnapshot(accountKey, reconciled.lists, reconciled.songs);
    }
  },

  registerList: (listInfo, songsList) => {
    const { currentAccountKey, lists, songs } = get();
    if (!currentAccountKey) return { unreferencedSongPaths: [] };

    const now = Date.now();
    const newSongs: Record<string, DownloadedSong> = { ...songs };
    const songIds: string[] = [];
    let existingCompletedCount = 0;
    let existingCompletedBytes = 0;

    for (const song of songsList) {
      songIds.push(song.id);
      const existing = newSongs[song.id];

      if (existing) {
        if (!existing.referencedBy.includes(listInfo.id)) {
          newSongs[song.id] = {
            ...existing,
            referencedBy: [...existing.referencedBy, listInfo.id],
          };
        }
        if (existing.status === 'completed') {
          existingCompletedCount++;
          existingCompletedBytes += existing.fileSize;
        }
      } else {
        const audioPath = getAudioFilePath(currentAccountKey, song.id);
        const artworkPath = song.coverArt
          ? getArtworkFilePath(currentAccountKey, song.coverArt)
          : undefined;

        newSongs[song.id] = {
          id: song.id,
          title: song.title,
          artist: song.artist,
          album: song.album,
          duration: song.duration,
          coverArt: song.coverArt,
          trackNumber: song.track,
          discNumber: song.discNumber,
          bitDepth: song.bitDepth,
          samplingRate: song.samplingRate,
          filePath: audioPath,
          artworkPath,
          fileSize: 0,
          status: 'pending',
          progress: 0,
          referencedBy: [listInfo.id],
          downloadedAt: 0,
          originalSong: song,
        };
      }
    }

    const existingList = lists[listInfo.id];
    const isAllCompleted = songsList.length > 0 && existingCompletedCount === songsList.length;

    const newList: DownloadedList = {
      id: listInfo.id,
      type: listInfo.type,
      name: listInfo.name,
      artistOrOwner: listInfo.artistOrOwner,
      coverArtId: listInfo.coverArtId,
      artworkPath: existingList?.artworkPath || (listInfo.coverArtId
        ? getArtworkFilePath(currentAccountKey, listInfo.coverArtId)
        : undefined),
      songIds,
      status: isAllCompleted ? 'completed' : 'pending',
      downloadedCount: existingCompletedCount,
      totalCount: songsList.length,
      totalBytes: existingCompletedBytes,
      createdAt: existingList?.createdAt ?? now,
      updatedAt: now,
    };

    const updatedLists = { ...lists, [listInfo.id]: newList };

    set({ lists: updatedLists, songs: newSongs });

    // Persist
    persistNow(currentAccountKey, updatedLists, newSongs);

    return { unreferencedSongPaths: [] };
  },

  syncListSongs: (listId, freshSongs) => {
    const { currentAccountKey, lists, songs } = get();
    const existingList = lists[listId];
    if (!currentAccountKey || !existingList) {
      return { newSongIds: [], unreferencedSongPaths: [] };
    }

    const newSongIds: string[] = [];
    const unreferencedSongPaths: string[] = [];
    const freshIds = new Set(freshSongs.map(s => s.id));
    const oldIds = new Set(existingList.songIds);

    const updatedSongs: Record<string, DownloadedSong> = { ...songs };

    // Detect added songs
    for (const song of freshSongs) {
      if (!oldIds.has(song.id)) {
        newSongIds.push(song.id);
      }
      const existing = updatedSongs[song.id];
      if (existing) {
        if (!existing.referencedBy.includes(listId)) {
          updatedSongs[song.id] = {
            ...existing,
            referencedBy: [...existing.referencedBy, listId],
          };
        }
      } else {
        const audioPath = getAudioFilePath(currentAccountKey, song.id);
        const artworkPath = song.coverArt
          ? getArtworkFilePath(currentAccountKey, song.coverArt)
          : undefined;

        updatedSongs[song.id] = {
          id: song.id,
          title: song.title,
          artist: song.artist,
          album: song.album,
          duration: song.duration,
          coverArt: song.coverArt,
          trackNumber: song.track,
          discNumber: song.discNumber,
          bitDepth: song.bitDepth,
          samplingRate: song.samplingRate,
          filePath: audioPath,
          artworkPath,
          fileSize: 0,
          status: 'pending',
          progress: 0,
          referencedBy: [listId],
          downloadedAt: 0,
          originalSong: song,
        };
      }
    }

    // Detect removed songs
    for (const oldId of existingList.songIds) {
      if (!freshIds.has(oldId)) {
        const songRecord = updatedSongs[oldId];
        if (songRecord) {
          const referencedBy = songRecord.referencedBy.filter(id => id !== listId);
          if (referencedBy.length === 0) {
            unreferencedSongPaths.push(songRecord.filePath);
            delete updatedSongs[oldId];
          } else {
            updatedSongs[oldId] = { ...songRecord, referencedBy };
          }
        }
      }
    }

    // Recalculate downloaded count
    let completedCount = 0;
    const allSongIds = freshSongs.map(s => s.id);
    for (const id of allSongIds) {
      if (updatedSongs[id]?.status === 'completed') {
        completedCount++;
      }
    }

    const updatedList: DownloadedList = {
      ...existingList,
      songIds: allSongIds,
      totalCount: freshSongs.length,
      downloadedCount: completedCount,
      status: completedCount === freshSongs.length && freshSongs.length > 0 ? 'completed' : 'pending',
      updatedAt: Date.now(),
    };

    const updatedLists = { ...lists, [listId]: updatedList };

    set({ lists: updatedLists, songs: updatedSongs });

    persistNow(currentAccountKey, updatedLists, updatedSongs);

    return { newSongIds, unreferencedSongPaths };
  },

  removeList: (listId) => {
    const { currentAccountKey, lists, songs } = get();
    const existingList = lists[listId];
    if (!currentAccountKey || !existingList) {
      return { unreferencedFiles: [] };
    }

    const unreferencedFiles: { audio: string; artwork?: string }[] = [];
    const updatedSongs: Record<string, DownloadedSong> = { ...songs };

    for (const songId of existingList.songIds) {
      const songRecord = updatedSongs[songId];
      if (songRecord) {
        const referencedBy = songRecord.referencedBy.filter(id => id !== listId);
        if (referencedBy.length === 0) {
          unreferencedFiles.push({
            audio: songRecord.filePath,
            artwork: songRecord.artworkPath,
          });
          delete updatedSongs[songId];
        } else {
          updatedSongs[songId] = { ...songRecord, referencedBy };
        }
      }
    }

    if (existingList.artworkPath) {
      unreferencedFiles.push({
        audio: '',
        artwork: existingList.artworkPath,
      });
    }

    const updatedLists = { ...lists };
    delete updatedLists[listId];

    set({ lists: updatedLists, songs: updatedSongs });

    persistNow(currentAccountKey, updatedLists, updatedSongs);

    return { unreferencedFiles };
  },

  updateSongProgress: (songId, progress, fileSize, status = 'downloading') => {
    const { currentAccountKey, songs } = get();
    const song = songs[songId];
    if (!song) return;

    const nextFileSize = fileSize ?? song.fileSize;
    // `fileSize` is expected size metadata (content length), never the running
    // byte count. Callers only pass it when the value is meaningful, so it can
    // be stored once instead of churning the persisted song on every tick.
    const statusChanged = song.status !== status;
    const sizeChanged = nextFileSize > 0 && song.fileSize !== nextFileSize;

    if (!statusChanged && !sizeChanged) {
      if (song.progress === progress) return;

      // Live progress lives outside `songs`, so screens that only read song
      // status do not re-render while bytes are streaming in.
      const now = Date.now();
      const lastUpdate = lastProgressUpdateAt.get(songId) ?? 0;
      if (now - lastUpdate < PROGRESS_UPDATE_INTERVAL_MS) return;
      lastProgressUpdateAt.set(songId, now);

      set(state => ({
        downloadProgress: { ...state.downloadProgress, [songId]: progress },
      }));
      return;
    }

    const updatedSong: DownloadedSong = {
      ...song,
      progress,
      status,
      fileSize: nextFileSize,
    };

    const updatedSongs = { ...songs, [songId]: updatedSong };
    set(state => ({
      songs: updatedSongs,
      downloadProgress: { ...state.downloadProgress, [songId]: progress },
    }));

    if (currentAccountKey) {
      scheduleProgressPersist(currentAccountKey);
    }
  },

  markSongCompleted: (songId, fileSize, filePath, artworkPath) => {
    const { currentAccountKey, lists, songs } = get();
    const song = songs[songId];
    if (!song) return;

    const updatedSong: DownloadedSong = {
      ...song,
      status: 'completed',
      progress: 1,
      fileSize,
      filePath,
      artworkPath: artworkPath ?? song.artworkPath,
      downloadedAt: Date.now(),
      error: undefined,
    };

    const updatedSongs = { ...songs, [songId]: updatedSong };

    // Incrementally update parent list counters. Recomputing every list's
    // songs here made finishing a large playlist quadratic.
    const wasCompleted = song.status === 'completed';
    const updatedLists = { ...lists };
    for (const listId of song.referencedBy) {
      const parentList = updatedLists[listId];
      if (!parentList) continue;

      const previousBytes = wasCompleted ? song.fileSize : 0;
      const downloadedCount = Math.min(
        parentList.totalCount,
        parentList.downloadedCount + (wasCompleted ? 0 : 1),
      );
      const totalBytes = Math.max(
        0,
        parentList.totalBytes - previousBytes + fileSize,
      );
      const listComplete =
        parentList.totalCount > 0 &&
        downloadedCount >= parentList.totalCount;

      updatedLists[listId] = {
        ...parentList,
        artworkPath: parentList.artworkPath || artworkPath,
        downloadedCount,
        totalBytes,
        status: listComplete ? 'completed' : parentList.status,
        updatedAt: Date.now(),
      };
    }

    set(state => {
      const downloadProgress = { ...state.downloadProgress };
      delete downloadProgress[songId];
      return { songs: updatedSongs, lists: updatedLists, downloadProgress };
    });
    lastProgressUpdateAt.delete(songId);

    if (currentAccountKey) {
      persistNow(currentAccountKey, updatedLists, updatedSongs);
    }
  },

  markSongError: (songId, error) => {
    const { currentAccountKey, lists, songs } = get();
    const song = songs[songId];
    if (!song) return;

    const wasCompleted = song.status === 'completed';

    const updatedSong: DownloadedSong = {
      ...song,
      status: 'error',
      error,
    };

    const updatedSongs = { ...songs, [songId]: updatedSong };

    // A failed re-download of a completed track no longer counts towards its
    // parent lists, so keep the cached counters honest.
    let updatedLists = lists;
    if (wasCompleted) {
      updatedLists = { ...lists };
      for (const listId of song.referencedBy) {
        const parentList = updatedLists[listId];
        if (!parentList) continue;
        updatedLists[listId] = {
          ...parentList,
          downloadedCount: Math.max(0, parentList.downloadedCount - 1),
          totalBytes: Math.max(0, parentList.totalBytes - song.fileSize),
          status: parentList.status === 'completed' ? 'error' : parentList.status,
          updatedAt: Date.now(),
        };
      }
    }

    set(state => {
      const downloadProgress = { ...state.downloadProgress };
      delete downloadProgress[songId];
      return { songs: updatedSongs, lists: updatedLists, downloadProgress };
    });
    lastProgressUpdateAt.delete(songId);

    if (currentAccountKey) {
      persistNow(currentAccountKey, updatedLists, updatedSongs);
    }
  },

  updateListStatus: (listId, status) => {
    const { currentAccountKey, lists } = get();
    const list = lists[listId];
    if (!list || list.status === status) return;

    const updatedLists = {
      ...lists,
      [listId]: { ...list, status, updatedAt: Date.now() },
    };
    set({ lists: updatedLists });

    if (currentAccountKey) {
      persistNow(currentAccountKey, updatedLists, get().songs);
    }
  },

  setListArtworkPath: (listId, artworkPath) => {
    const { currentAccountKey, lists } = get();
    const list = lists[listId];
    if (!list || list.artworkPath === artworkPath) return;

    const updatedLists = {
      ...lists,
      [listId]: { ...list, artworkPath, updatedAt: Date.now() },
    };
    set({ lists: updatedLists });

    if (currentAccountKey) {
      persistNow(currentAccountKey, updatedLists, get().songs);
    }
  },

  clearAccountDownloads: (accountKey) => {
    cancelPendingProgressPersist();
    deleteItem(STORES.OFFLINE_DOWNLOADS, getAccountStorageKey(accountKey));
    if (get().currentAccountKey === accountKey) {
      set({
        currentAccountKey: null,
        lists: {},
        songs: {},
        downloadProgress: {},
      });
      lastProgressUpdateAt.clear();
    }
  },

  setCellularAllowed: (allowed) => {
    const nextSettings: OfflineDownloadSettings = { cellularAllowed: allowed };
    set({ settings: nextSettings });
    setItem(STORES.OFFLINE_DOWNLOADS, SETTINGS_KEY, nextSettings);
  },

  getList: (listId) => get().lists[listId],
  getSong: (songId) => get().songs[songId],
  isSongDownloaded: (songId) => get().songs[songId]?.status === 'completed',
  isListDownloaded: (listId) => {
    const list = get().lists[listId];
    return !!list && list.status === 'completed';
  },
  getListStatus: (listId) => get().lists[listId]?.status ?? 'idle',

  getStorageUsage: () => {
    const { lists, songs } = get();
    let totalBytes = 0;
    let completedSongs = 0;

    for (const song of Object.values(songs)) {
      if (song.status === 'completed') {
        totalBytes += song.fileSize;
        completedSongs++;
      }
    }

    return {
      totalBytes,
      totalSongs: completedSongs,
      totalLists: Object.keys(lists).length,
    };
  },
}));
