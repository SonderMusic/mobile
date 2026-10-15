import type { SubsonicSong } from './subsonic';

export type DownloadStatus =
  | 'idle'
  | 'pending'
  | 'downloading'
  | 'completed'
  | 'paused'
  | 'error';

export type DownloadListType = 'album' | 'playlist' | 'liked-songs';

export interface DownloadedSong {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  coverArt?: string;
  trackNumber?: number;
  discNumber?: number;
  bitDepth?: number;
  samplingRate?: number;
  filePath: string;
  artworkPath?: string;
  fileSize: number;
  status: DownloadStatus;
  progress: number; // 0 to 1
  error?: string;
  referencedBy: string[]; // List IDs that include this song
  downloadedAt: number;
  originalSong?: SubsonicSong; // Preserved original metadata for offline browsing
}

export interface DownloadedList {
  id: string; // album ID, playlist ID, or 'liked-songs'
  type: DownloadListType;
  name: string;
  artistOrOwner?: string;
  coverArtId?: string;
  artworkPath?: string;
  songIds: string[]; // Ordered song IDs
  status: DownloadStatus;
  downloadedCount: number;
  totalCount: number;
  totalBytes: number;
  createdAt: number;
  updatedAt: number;
}

export interface OfflineDownloadSettings {
  cellularAllowed: boolean;
}

export interface OfflineStorageUsage {
  totalBytes: number;
  totalSongs: number;
  totalLists: number;
}
