import RNFS from 'react-native-fs';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import subsonicService from '../utils/subsonic';
import { useOfflineDownloadStore } from '../stores/offline-downloads-store';
import type { SubsonicSong } from '../types/subsonic';
import type { DownloadListType } from '../types/offline-downloads';
import {
  getAccountOfflineDir,
  getAudioDir,
  getArtworkDir,
  getAudioFilePath,
  getArtworkFilePath,
  toLocalImageUri,
} from '../utils/offline-paths';

interface DownloadJob {
  songId: string;
  accountKey: string;
  rnfsJobId?: number;
  interruption?: 'paused' | 'cancelled';
}

export class DownloadManager {
  private static instance: DownloadManager;

  private queue: DownloadJob[] = [];
  private activeJobs: Map<string, DownloadJob> = new Map();
  private maxConcurrent = 2;
  private isProcessing = false;
  private netInfoUnsubscribe: (() => void) | null = null;
  private isConnected = false;
  private isCellular = false;
  private idleResolvers: (() => void)[] = [];
  private accountGeneration = 0;
  private networkGeneration = 0;
  private artworkJobs = new Set<{ rnfsJobId: number; interrupted: boolean; tmpPath: string }>();

  private constructor() {
    this.initNetworkListener();
    useOfflineDownloadStore.subscribe((state, previous) => {
      if (state.currentAccountKey !== previous.currentAccountKey) {
        this.accountGeneration++;
        if (previous.currentAccountKey) {
          this.cancelAllForAccount(previous.currentAccountKey);
        }
        this.stopArtworkDownloads();
      }
      if (state.settings.cellularAllowed !== previous.settings.cellularAllowed) {
        this.handleDownloadPermissionChange();
      }
    });
  }

  static getInstance(): DownloadManager {
    if (!DownloadManager.instance) {
      DownloadManager.instance = new DownloadManager();
    }
    return DownloadManager.instance;
  }

  private initNetworkListener() {
    let receivedEvent = false;
    NetInfo.fetch().then((state: NetInfoState) => {
      if (!receivedEvent) this.handleNetworkChange(state);
    }).catch(() => {});

    this.netInfoUnsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      receivedEvent = true;
      this.handleNetworkChange(state);
    });
  }

  private handleNetworkChange(state: NetInfoState) {
    this.isConnected = !!state.isConnected && (state.isInternetReachable ?? true);
    this.isCellular = state.type === 'cellular';

    this.handleDownloadPermissionChange();
  }

  private handleDownloadPermissionChange() {
    if (this.canDownload()) {
      this.processQueue();
      return;
    }

    this.networkGeneration++;
    for (const job of this.activeJobs.values()) {
      if (job.interruption) continue;
      job.interruption = 'paused';
      this.markJobPaused(job);
      if (job.rnfsJobId !== undefined) {
        try { RNFS.stopDownload(job.rnfsJobId); } catch {}
      }
    }
    for (const job of this.queue) this.markJobPaused(job);
    this.stopArtworkDownloads();
  }

  private stopArtworkDownloads() {
    for (const job of this.artworkJobs) {
      if (job.interrupted) continue;
      job.interrupted = true;
      try { RNFS.stopDownload(job.rnfsJobId); } catch {}
    }
  }

  private markJobPaused(job: DownloadJob) {
    const store = useOfflineDownloadStore.getState();
    if (store.currentAccountKey !== job.accountKey) return;
    const song = store.songs[job.songId];
    if (!song || song.status === 'completed') return;
    store.updateSongProgress(job.songId, song.progress, undefined, 'paused');
    for (const listId of song.referencedBy) store.updateListStatus(listId, 'paused');
  }

  private isJobCurrent(job: DownloadJob): boolean {
    const store = useOfflineDownloadStore.getState();
    return !job.interruption && this.activeJobs.get(`${job.accountKey}:${job.songId}`) === job &&
      store.currentAccountKey === job.accountKey && !!store.songs[job.songId];
  }

  private canDownload(): boolean {
    if (!this.isConnected) return false;
    const settings = useOfflineDownloadStore.getState().settings;
    if (this.isCellular && !settings.cellularAllowed) return false;
    return true;
  }

  private async ensureDirectories(accountKey: string): Promise<void> {
    const audioDir = getAudioDir(accountKey);
    const artworkDir = getArtworkDir(accountKey);

    if (!(await RNFS.exists(audioDir))) {
      await RNFS.mkdir(audioDir);
    }
    if (!(await RNFS.exists(artworkDir))) {
      await RNFS.mkdir(artworkDir);
    }
  }

  /**
   * Start downloading an entire collection (album, playlist, or liked songs)
   */
  async downloadList(
    listInfo: {
      id: string;
      type: DownloadListType;
      name: string;
      artistOrOwner?: string;
      coverArtId?: string;
    },
    songs: SubsonicSong[],
  ): Promise<void> {
    const accountKey = useOfflineDownloadStore.getState().currentAccountKey;
    if (!accountKey) {
      throw new Error('No account logged in for offline downloads');
    }

    const generation = this.accountGeneration;
    await this.ensureDirectories(accountKey);
    if (generation !== this.accountGeneration ||
        useOfflineDownloadStore.getState().currentAccountKey !== accountKey) return;

    // Resolve candidates for cover art
    const candidateCoverArtIds = [
      listInfo.coverArtId,
      listInfo.type === 'album' ? listInfo.id : undefined,
      songs.find(s => s.coverArt)?.coverArt,
      songs[0]?.id,
    ].filter(Boolean) as string[];

    const effectiveCoverArtId = candidateCoverArtIds[0];

    // Register list and its songs in store
    useOfflineDownloadStore.getState().registerList(
      { ...listInfo, coverArtId: effectiveCoverArtId },
      songs,
    );
    useOfflineDownloadStore.getState().updateListStatus(listInfo.id, 'downloading');

    // Download list cover art if candidate present
    (async () => {
      for (const id of candidateCoverArtIds) {
        try {
          const path = await this.downloadArtwork(accountKey, id);
          if (generation !== this.accountGeneration) return;
          if (path && (await RNFS.exists(path)) && generation === this.accountGeneration) {
            useOfflineDownloadStore.getState().setListArtworkPath(listInfo.id, path);
            break;
          }
        } catch {}
      }
    })().catch(err => {
      console.warn('[DownloadManager] Failed to download list artwork:', err);
    });

    // Queue uncompleted songs
    const storeSongs = useOfflineDownloadStore.getState().songs;
    for (const song of songs) {
      const record = storeSongs[song.id];
      if (!record || record.status !== 'completed') {
        this.enqueueSong(song.id, accountKey);
      }
    }

    this.processQueue();
  }

  /**
   * Sync an already downloaded list with fresh songs from server
   */
  async syncList(listId: string, freshSongs: SubsonicSong[]): Promise<void> {
    const accountKey = useOfflineDownloadStore.getState().currentAccountKey;
    if (!accountKey) return;

    const { newSongIds, unreferencedSongPaths } =
      useOfflineDownloadStore.getState().syncListSongs(listId, freshSongs);

    // Delete unreferenced files from disk
    for (const path of unreferencedSongPaths) {
      try {
        if (await RNFS.exists(path)) {
          await RNFS.unlink(path);
        }
      } catch (e) {
        console.warn('[DownloadManager] Failed to delete unreferenced audio file:', path, e);
      }
    }

    // Queue new songs
    for (const songId of newSongIds) {
      this.enqueueSong(songId, accountKey);
    }

    this.processQueue();
  }

  /**
   * Remove a downloaded list and clean up unreferenced files from disk
   */
  async removeList(listId: string): Promise<void> {
    const { unreferencedFiles } = useOfflineDownloadStore.getState().removeList(listId);

    for (const file of unreferencedFiles) {
      const songId = Object.keys(useOfflineDownloadStore.getState().songs).find(
        id => getAudioFilePath(useOfflineDownloadStore.getState().currentAccountKey || '', id) === file.audio,
      );

      // Cancel active job if currently downloading
      if (songId) {
        const job = this.activeJobs.get(`${useOfflineDownloadStore.getState().currentAccountKey}:${songId}`);
        if (job && job.rnfsJobId !== undefined) {
          try {
            RNFS.stopDownload(job.rnfsJobId);
          } catch {}
          this.activeJobs.delete(`${job.accountKey}:${songId}`);
        }
      }

      // Filter from queue
      this.queue = this.queue.filter(j => {
        const expectedPath = getAudioFilePath(j.accountKey, j.songId);
        return file.audio !== expectedPath;
      });

      // Remove audio file
      if (file.audio) {
        try {
          if (await RNFS.exists(file.audio)) {
            await RNFS.unlink(file.audio);
          }
          const tmp = `${file.audio}.tmp`;
          if (await RNFS.exists(tmp)) {
            await RNFS.unlink(tmp);
          }
        } catch (e) {
          console.warn('[DownloadManager] Failed to remove audio file:', file.audio, e);
        }
      }

      // Remove artwork file
      if (file.artwork) {
        try {
          if (await RNFS.exists(file.artwork)) {
            await RNFS.unlink(file.artwork);
          }
        } catch (e) {
          console.warn('[DownloadManager] Failed to remove artwork file:', file.artwork, e);
        }
      }
    }
  }

  waitForQueue(): Promise<void> {
    if (this.queue.length === 0 && this.activeJobs.size === 0) {
      return Promise.resolve();
    }
    return new Promise(resolve => {
      this.idleResolvers.push(resolve);
    });
  }

  private notifyIdleIfDone() {
    if (this.queue.length === 0 && this.activeJobs.size === 0) {
      const resolvers = [...this.idleResolvers];
      this.idleResolvers = [];
      resolvers.forEach(r => r());
    }
  }

  private enqueueSong(songId: string, accountKey: string) {
    if (this.queue.some(j => j.songId === songId && j.accountKey === accountKey)) return;
    if (this.activeJobs.has(`${accountKey}:${songId}`)) return;

    if (useOfflineDownloadStore.getState().currentAccountKey !== accountKey) return;
    const job = { songId, accountKey };
    this.queue.push(job);
    if (!this.canDownload()) this.markJobPaused(job);
  }

  private async processQueue() {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      while (this.queue.length > 0 && this.activeJobs.size < this.maxConcurrent) {
        if (!this.canDownload()) {
          break;
        }

        const job = this.queue.shift();
        if (!job) break;

        if (job.accountKey !== useOfflineDownloadStore.getState().currentAccountKey) continue;
        this.startDownload(job);
      }
    } finally {
      this.isProcessing = false;
    }
  }

  private async startDownload(job: DownloadJob) {
    const { songId, accountKey } = job;
    const jobKey = `${accountKey}:${songId}`;
    this.activeJobs.set(jobKey, job);

    const finalPath = getAudioFilePath(accountKey, songId);
    const tmpPath = `${finalPath}.tmp`;

    try {
      if (!this.isJobCurrent(job)) return;
      const store = useOfflineDownloadStore.getState();
      const song = store.songs[songId];
      const streamUrl = subsonicService.generateStreamUrl(songId);
      if (!streamUrl) throw new Error('No stream URL available');

      await this.ensureDirectories(accountKey);
      if (!this.isJobCurrent(job)) return;
      const hasTmp = await RNFS.exists(tmpPath);
      if (!this.isJobCurrent(job)) return;
      if (hasTmp) await RNFS.unlink(tmpPath).catch(() => {});
      if (!this.isJobCurrent(job) || !this.canDownload()) return;

      store.updateSongProgress(songId, 0, 0, 'downloading');
      for (const listId of song.referencedBy) store.updateListStatus(listId, 'downloading');

      const downloadResult = RNFS.downloadFile({
        fromUrl: streamUrl,
        toFile: tmpPath,
        background: true,
        discretionary: false,
        progressDivider: 2,
        begin: res => {
          if (!this.isJobCurrent(job)) return;
          store.updateSongProgress(songId, 0, res.contentLength, 'downloading');
        },
        progress: res => {
          if (!this.isJobCurrent(job)) return;
          const total = res.contentLength > 0 ? res.contentLength : song.fileSize || 1;
          const p = Math.min(1, Math.max(0, res.bytesWritten / total));
          store.updateSongProgress(songId, p, res.bytesWritten, 'downloading');
        },
      });

      job.rnfsJobId = downloadResult.jobId;
      if (job.interruption) {
        try { RNFS.stopDownload(job.rnfsJobId); } catch {}
      }

      const response = await downloadResult.promise;
      if (!this.isJobCurrent(job)) return;

      if (response.statusCode === 200 || response.statusCode === 206) {
        const hasFinal = await RNFS.exists(finalPath);
        if (!this.isJobCurrent(job)) return;
        if (hasFinal) await RNFS.unlink(finalPath).catch(() => {});
        if (!this.isJobCurrent(job)) return;
        await RNFS.moveFile(tmpPath, finalPath);
        if (!this.isJobCurrent(job)) return;

        const stat = await RNFS.stat(finalPath);
        if (!this.isJobCurrent(job)) return;
        const actualSize = Number(stat.size) || 0;

        let artworkPath: string | undefined;
        const candidateCoverIds = [
          song.coverArt,
          song.originalSong?.albumId,
          song.id,
        ].filter(Boolean) as string[];

        for (const coverId of candidateCoverIds) {
          try {
            const path = await this.downloadArtwork(accountKey, coverId);
            if (!this.isJobCurrent(job)) return;
            if (path && (await RNFS.exists(path))) {
              if (!this.isJobCurrent(job)) return;
              artworkPath = path;
              break;
            }
          } catch {}
        }

        if (!this.isJobCurrent(job)) return;
        if (artworkPath) {
          for (const listId of song.referencedBy) {
            const list = store.lists[listId];
            if (list) {
              if (!list.artworkPath) {
                useOfflineDownloadStore.getState().setListArtworkPath(listId, artworkPath);
              } else {
                const exists = await RNFS.exists(list.artworkPath).catch(() => false);
                if (!this.isJobCurrent(job)) return;
                if (!exists) {
                  useOfflineDownloadStore.getState().setListArtworkPath(listId, artworkPath);
                }
              }
            }
          }
        }

        if (!this.isJobCurrent(job)) return;
        useOfflineDownloadStore.getState().markSongCompleted(
          songId,
          actualSize,
          finalPath,
          artworkPath,
        );
      } else {
        throw new Error(`Download failed with status ${response.statusCode}`);
      }
    } catch (error) {
      await RNFS.unlink(tmpPath).catch(() => {});
      if (this.isJobCurrent(job)) {
        const message = error instanceof Error ? error.message : 'Unknown download error';
        useOfflineDownloadStore.getState().markSongError(songId, message);
      }
    } finally {
      // Keep the slot occupied until cleanup finishes so a retry cannot share its temp file.
      if (job.interruption) await RNFS.unlink(tmpPath).catch(() => {});
      if (this.activeJobs.get(jobKey) === job) this.activeJobs.delete(jobKey);
      if (job.interruption === 'paused' &&
          useOfflineDownloadStore.getState().currentAccountKey === accountKey &&
          useOfflineDownloadStore.getState().songs[songId]?.status !== 'completed' &&
          useOfflineDownloadStore.getState().songs[songId]) {
        this.enqueueSong(songId, accountKey);
      }
      this.processQueue();
      this.notifyIdleIfDone();
    }
  }

  async downloadArtwork(accountKey: string, coverArtId: string): Promise<string | undefined> {
    if (!coverArtId || coverArtId.trim() === '') return undefined;
    const generation = this.accountGeneration;
    const networkGeneration = this.networkGeneration;
    const isCurrent = () => generation === this.accountGeneration &&
      useOfflineDownloadStore.getState().currentAccountKey === accountKey;
    if (!isCurrent()) return undefined;
    await this.ensureDirectories(accountKey);
    if (!isCurrent()) return undefined;
    const artworkPath = getArtworkFilePath(accountKey, coverArtId);
    try {
      if (await RNFS.exists(artworkPath)) {
        return isCurrent() ? artworkPath : undefined;
      }
    } catch {}

    if (!isCurrent() || !this.canDownload() || networkGeneration !== this.networkGeneration) return undefined;
    const coverUrl = subsonicService.getCoverArtUrl(coverArtId, 500);
    if (!coverUrl) return undefined;

    const tmpArtwork = `${artworkPath}.tmp`;
    // A stopped transfer must finish cleanup before another can use the same temp file.
    if ([...this.artworkJobs].some(active => active.tmpPath === tmpArtwork)) return undefined;
    let job: { rnfsJobId: number; interrupted: boolean; tmpPath: string } | undefined;
    try {
      const result = RNFS.downloadFile({ fromUrl: coverUrl, toFile: tmpArtwork });
      job = { rnfsJobId: result.jobId, interrupted: false, tmpPath: tmpArtwork };
      this.artworkJobs.add(job);
      const res = await result.promise;
      if (!isCurrent() || job.interrupted || !this.canDownload()) return undefined;

      if (res.statusCode === 200) {
        const exists = await RNFS.exists(artworkPath);
        if (!isCurrent() || job.interrupted) return undefined;
        if (exists) await RNFS.unlink(artworkPath).catch(() => {});
        if (!isCurrent() || job.interrupted) return undefined;
        await RNFS.moveFile(tmpArtwork, artworkPath);
        return isCurrent() && !job.interrupted ? artworkPath : undefined;
      }
      return undefined;
    } catch {
      return undefined;
    } finally {
      await RNFS.unlink(tmpArtwork).catch(() => {});
      if (job) this.artworkJobs.delete(job);
    }
  }

  /**
   * Resolves the best local or remote artwork URI for a given collection or cover art ID.
   * Guarantees file:// scheme on all platforms if local, avoiding Fresco loading failures on Android.
   */
  async resolveArtworkUri({
    listId,
    coverArtId,
    size,
  }: {
    listId?: string;
    coverArtId?: string;
    size?: number;
  }): Promise<string | null> {
    const store = useOfflineDownloadStore.getState();
    const accountKey = store.currentAccountKey;

    if (accountKey) {
      const list = listId ? store.lists[listId] : undefined;
      const candidatePaths: string[] = [];

      if (list?.artworkPath) {
        candidatePaths.push(list.artworkPath);
      }
      if (coverArtId) {
        candidatePaths.push(getArtworkFilePath(accountKey, coverArtId));
      }
      if (listId) {
        candidatePaths.push(getArtworkFilePath(accountKey, listId));
      }
      if (list?.songIds) {
        for (const sId of list.songIds) {
          const s = store.songs[sId];
          if (s?.artworkPath) {
            candidatePaths.push(s.artworkPath);
            break;
          }
        }
      }

      for (const path of candidatePaths) {
        try {
          if (await RNFS.exists(path)) {
            return toLocalImageUri(path);
          }
        } catch {}
      }
    }

    const remoteId = coverArtId || listId;
    if (remoteId) {
      return subsonicService.getCoverArtUrl(remoteId, size);
    }

    return null;
  }

  /**
   * Abort and cancel all ongoing downloads for an account
   */
  cancelAllForAccount(accountKey: string) {
    if (useOfflineDownloadStore.getState().currentAccountKey === accountKey) {
      this.accountGeneration++;
      this.stopArtworkDownloads();
    }
    for (const job of this.activeJobs.values()) {
      if (job.accountKey !== accountKey) continue;
      job.interruption = 'cancelled';
      if (job.rnfsJobId !== undefined) {
        try { RNFS.stopDownload(job.rnfsJobId); } catch {}
      }
    }

    this.queue = this.queue.filter(j => j.accountKey !== accountKey);
    this.notifyIdleIfDone();
  }

  /**
   * Completely clear an account's offline storage and state
   */
  async clearAccount(accountKey: string): Promise<void> {
    this.cancelAllForAccount(accountKey);

    const dir = getAccountOfflineDir(accountKey);
    try {
      if (await RNFS.exists(dir)) {
        await RNFS.unlink(dir);
      }
    } catch (error) {
      console.warn('[DownloadManager] Error clearing account offline directory:', error);
    }

    useOfflineDownloadStore.getState().clearAccountDownloads(accountKey);
  }
}

export const downloadManager = DownloadManager.getInstance();
