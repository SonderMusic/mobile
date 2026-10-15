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

function getAccountStorageKey(accountKey: string): string {
  return `account-data-${accountKey}`;
}

export const useOfflineDownloadStore = create<OfflineDownloadState>((set, get) => ({
  currentAccountKey: null,
  lists: {},
  songs: {},
  settings: {
    cellularAllowed: false,
  },
  isInitialized: false,

  initializeForAccount: (accountKey: string | null) => {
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

    set({
      currentAccountKey: accountKey,
      lists: storedData?.lists ?? {},
      songs: storedData?.songs ?? {},
      settings,
      isInitialized: true,
    });
  },

  registerList: (listInfo, songsList) => {
    const { currentAccountKey, lists, songs } = get();
    if (!currentAccountKey) return { unreferencedSongPaths: [] };

    const now = Date.now();
    const newSongs: Record<string, DownloadedSong> = { ...songs };
    const songIds: string[] = [];
    let existingCompletedCount = 0;

    for (const song of songsList) {
      songIds.push(song.id);
      const existing = newSongs[song.id];

      if (existing) {
        if (!existing.referencedBy.includes(listInfo.id)) {
          existing.referencedBy = [...existing.referencedBy, listInfo.id];
        }
        if (existing.status === 'completed') {
          existingCompletedCount++;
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
      totalBytes: existingList?.totalBytes ?? 0,
      createdAt: existingList?.createdAt ?? now,
      updatedAt: now,
    };

    const updatedLists = { ...lists, [listInfo.id]: newList };

    set({ lists: updatedLists, songs: newSongs });

    // Persist
    setItem(STORES.OFFLINE_DOWNLOADS, getAccountStorageKey(currentAccountKey), {
      lists: updatedLists,
      songs: newSongs,
    });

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
          existing.referencedBy = [...existing.referencedBy, listId];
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
          songRecord.referencedBy = songRecord.referencedBy.filter(id => id !== listId);
          if (songRecord.referencedBy.length === 0) {
            unreferencedSongPaths.push(songRecord.filePath);
            delete updatedSongs[oldId];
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

    setItem(STORES.OFFLINE_DOWNLOADS, getAccountStorageKey(currentAccountKey), {
      lists: updatedLists,
      songs: updatedSongs,
    });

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
        songRecord.referencedBy = songRecord.referencedBy.filter(id => id !== listId);
        if (songRecord.referencedBy.length === 0) {
          unreferencedFiles.push({
            audio: songRecord.filePath,
            artwork: songRecord.artworkPath,
          });
          delete updatedSongs[songId];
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

    setItem(STORES.OFFLINE_DOWNLOADS, getAccountStorageKey(currentAccountKey), {
      lists: updatedLists,
      songs: updatedSongs,
    });

    return { unreferencedFiles };
  },

  updateSongProgress: (songId, progress, fileSize, status = 'downloading') => {
    const { currentAccountKey, songs } = get();
    const song = songs[songId];
    if (!song) return;

    const updatedSong: DownloadedSong = {
      ...song,
      progress,
      status,
      fileSize: fileSize ?? song.fileSize,
    };

    const updatedSongs = { ...songs, [songId]: updatedSong };
    set({ songs: updatedSongs });

    if (currentAccountKey) {
      setItem(STORES.OFFLINE_DOWNLOADS, getAccountStorageKey(currentAccountKey), {
        lists: get().lists,
        songs: updatedSongs,
      });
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

    // Update parent lists completion count, status & artworkPath
    const updatedLists = { ...lists };
    for (const listId of song.referencedBy) {
      const parentList = updatedLists[listId];
      if (parentList) {
        let completed = 0;
        let totalSize = 0;
        for (const sId of parentList.songIds) {
          const s = sId === songId ? updatedSong : updatedSongs[sId];
          if (s?.status === 'completed') {
            completed++;
            totalSize += s.fileSize;
          }
        }
        updatedLists[listId] = {
          ...parentList,
          artworkPath: parentList.artworkPath || artworkPath,
          downloadedCount: completed,
          totalBytes: totalSize,
          status: completed === parentList.totalCount && parentList.totalCount > 0 ? 'completed' : parentList.status,
          updatedAt: Date.now(),
        };
      }
    }

    set({ songs: updatedSongs, lists: updatedLists });

    if (currentAccountKey) {
      setItem(STORES.OFFLINE_DOWNLOADS, getAccountStorageKey(currentAccountKey), {
        lists: updatedLists,
        songs: updatedSongs,
      });
    }
  },

  markSongError: (songId, error) => {
    const { currentAccountKey, songs } = get();
    const song = songs[songId];
    if (!song) return;

    const updatedSong: DownloadedSong = {
      ...song,
      status: 'error',
      error,
    };

    const updatedSongs = { ...songs, [songId]: updatedSong };
    set({ songs: updatedSongs });

    if (currentAccountKey) {
      setItem(STORES.OFFLINE_DOWNLOADS, getAccountStorageKey(currentAccountKey), {
        lists: get().lists,
        songs: updatedSongs,
      });
    }
  },

  updateListStatus: (listId, status) => {
    const { currentAccountKey, lists } = get();
    const list = lists[listId];
    if (!list) return;

    const updatedLists = {
      ...lists,
      [listId]: { ...list, status, updatedAt: Date.now() },
    };
    set({ lists: updatedLists });

    if (currentAccountKey) {
      setItem(STORES.OFFLINE_DOWNLOADS, getAccountStorageKey(currentAccountKey), {
        lists: updatedLists,
        songs: get().songs,
      });
    }
  },

  setListArtworkPath: (listId, artworkPath) => {
    const { currentAccountKey, lists } = get();
    const list = lists[listId];
    if (!list) return;

    const updatedLists = {
      ...lists,
      [listId]: { ...list, artworkPath, updatedAt: Date.now() },
    };
    set({ lists: updatedLists });

    if (currentAccountKey) {
      setItem(STORES.OFFLINE_DOWNLOADS, getAccountStorageKey(currentAccountKey), {
        lists: updatedLists,
        songs: get().songs,
      });
    }
  },

  clearAccountDownloads: (accountKey) => {
    deleteItem(STORES.OFFLINE_DOWNLOADS, getAccountStorageKey(accountKey));
    if (get().currentAccountKey === accountKey) {
      set({
        currentAccountKey: null,
        lists: {},
        songs: {},
      });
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
