import { Platform } from 'react-native';
import RNFS from 'react-native-fs';
import { SubsonicService } from '../services/subsonic-service';
import subsonicService from '../utils/subsonic';
import type {
  SubsonicCredentials,
} from '../types/subsonic';
import type { TranscodingFormat } from '../types/transcoding';
import type {
  CacheMetadata,
  CacheProgress,
  ChunkedStreamOptions,
  NetworkState,
} from '../types/audio-cache';
import { useAudioCacheStore } from '../stores/audio-cache-store';

// Get the underlying store for non-React usage
const audioCacheStore = useAudioCacheStore;

const CACHE_DIR = `${RNFS.CachesDirectoryPath}/audio-cache`;

function isExpectedAudioMime(format: TranscodingFormat, mime: string): boolean {
  const expected: Record<TranscodingFormat, string[]> = {
    opus: ['audio/ogg', 'audio/opus', 'application/ogg'],
    mp3: ['audio/mpeg', 'audio/mp3'],
    aac: ['audio/aac', 'audio/aacp', 'audio/mp4'],
    ogg: ['audio/ogg', 'application/ogg'],
    flac16: ['audio/flac', 'audio/x-flac'],
  };
  return expected[format].some(type => mime.toLowerCase().includes(type));
}
// const METADATA_FILE = `${CACHE_DIR}/metadata.json`;

interface AudioFileInfo {
  filePath: string;
  size: number;
  exists: boolean;
}

export class AudioCacheService {
  private static instance: AudioCacheService;
  private subsonicService: SubsonicService;
  private credentials: SubsonicCredentials | null = null;
  private abortControllers: Map<string, AbortController> = new Map();
  private isInitialized = false;

  private constructor() {
    this.subsonicService = subsonicService as SubsonicService;
  }

  static getInstance(): AudioCacheService {
    if (!AudioCacheService.instance) {
      AudioCacheService.instance = new AudioCacheService();
    }
    return AudioCacheService.instance;
  }

  async initialize(): Promise<void> {
    if (this.isInitialized) return;

    try {
      // Ensure cache directory exists
      const exists = await RNFS.exists(CACHE_DIR);
      if (!exists) {
        await RNFS.mkdir(CACHE_DIR);
      }

      // Load credentials from SubsonicService
      const status = await this.subsonicService.getCredentialsStatus();
      if (status.configured && status.username) {
        // We need to get the actual credentials - this is a limitation
        // The service stores them internally, we'll need to access them differently
        // For now, we'll generate stream URLs using the service
      }

      this.isInitialized = true;
      console.log('[AudioCacheService] Initialized successfully');
    } catch (error) {
      console.error('[AudioCacheService] Initialization failed:', error);
      throw error;
    }
  }

  setCredentials(credentials: SubsonicCredentials): void {
    this.credentials = credentials;
  }

  private getStreamUrl(songId: string): string | null {
    return this.subsonicService.generateStreamUrl(
      songId,
      this.subsonicService.getSelectedTranscodingProfile(),
    );
  }

  getCacheKey(songId: string): string {
    return this.subsonicService.getTranscodingCacheKey(songId);
  }

  private getCacheFilePath(cacheKey: string): string {
    return `${CACHE_DIR}/${encodeURIComponent(cacheKey)}.cache`;
  }

  private getMetadataFilePath(cacheKey: string): string {
    return `${CACHE_DIR}/${encodeURIComponent(cacheKey)}.meta.json`;
  }

  isSongCached(songId: string): boolean {
    return Boolean(
      audioCacheStore.getState().cache.get(this.getCacheKey(songId))?.isComplete,
    );
  }

  async ensureCacheDirectory(): Promise<void> {
    const exists = await RNFS.exists(CACHE_DIR);
    if (!exists) {
      await RNFS.mkdir(CACHE_DIR);
    }
  }

  async getAudioFileInfo(
    songId: string,
    cacheKey = this.getCacheKey(songId),
  ): Promise<AudioFileInfo> {
    const filePath = this.getCacheFilePath(cacheKey);
    const exists = await RNFS.exists(filePath);
    if (exists) {
      const stat = await RNFS.stat(filePath);
      return { filePath, size: stat.size, exists: true };
    }
    return { filePath, size: 0, exists: false };
  }

  async saveMetadata(metadata: CacheMetadata): Promise<void> {
    const cacheKey = metadata.cacheKey ?? this.getCacheKey(metadata.songId);
    const filePath = this.getMetadataFilePath(cacheKey);
    await RNFS.writeFile(filePath, JSON.stringify({ ...metadata, cacheKey }), 'utf8');
  }

  async loadMetadata(
    songId: string,
    cacheKey = this.getCacheKey(songId),
  ): Promise<CacheMetadata | null> {
    const filePath = this.getMetadataFilePath(cacheKey);
    const exists = await RNFS.exists(filePath);
    if (!exists) return null;
    try {
      const content = await RNFS.readFile(filePath, 'utf8');
      return JSON.parse(content) as CacheMetadata;
    } catch (error) {
      console.error(`[AudioCacheService] Failed to load metadata for ${songId}:`, error);
      return null;
    }
  }

  async deleteMetadata(
    songId: string,
    cacheKey = this.getCacheKey(songId),
  ): Promise<void> {
    const filePath = this.getMetadataFilePath(cacheKey);
    const exists = await RNFS.exists(filePath);
    if (exists) {
      await RNFS.unlink(filePath);
    }
  }

  async deleteAudioFile(
    songId: string,
    cacheKey = this.getCacheKey(songId),
  ): Promise<void> {
    const filePath = this.getCacheFilePath(cacheKey);
    const exists = await RNFS.exists(filePath);
    if (exists) {
      await RNFS.unlink(filePath);
    }
  }

  async deleteAllCacheFiles(
    songId: string,
    cacheKey = this.getCacheKey(songId),
  ): Promise<void> {
    await Promise.all([
      this.deleteAudioFile(songId, cacheKey),
      this.deleteMetadata(songId, cacheKey),
    ]);
  }

  async streamAndCacheChunked(
    songId: string,
    options: Partial<ChunkedStreamOptions> = {}
  ): Promise<string> {
    const cacheKey = this.getCacheKey(songId);
    const selectedProfileId = this.subsonicService.getSelectedTranscodingProfileId();
    const selectedProfile = this.subsonicService.getSelectedTranscodingProfile();
    const streamUrl = this.getStreamUrl(songId);
    if (!streamUrl) {
      throw new Error('No stream URL available - check Subsonic credentials');
    }

    const signal = options.signal;
    const filePath = this.getCacheFilePath(cacheKey);

    // Check if already fully cached
    const existingMeta = await this.loadMetadata(songId, cacheKey);
    if (existingMeta?.isComplete) {
      const fileInfo = await this.getAudioFileInfo(songId, cacheKey);
      if (fileInfo.exists && fileInfo.size === existingMeta.size) {
        return filePath;
      }
    }

    const abortController = new AbortController();
    this.abortControllers.set(cacheKey, abortController);
    const effectiveSignal = signal ?? abortController.signal;

    const progress: CacheProgress = {
      songId,
      cacheKey,
      progress: 0,
      bytesCached: 0,
      totalBytes: 0,
      status: 'downloading',
    };
    audioCacheStore.getState().setProgress(progress);

    const tmpPath = `${filePath}.tmp`;
    let totalBytes = 0;
    let contentType = '';
    let jobId = -1;

    try {
      await this.ensureCacheDirectory();
      // Remove stale tmp
      if (await RNFS.exists(tmpPath)) await RNFS.unlink(tmpPath).catch(() => {});

      const job = RNFS.downloadFile({
        fromUrl: streamUrl,
        toFile: tmpPath,
        background: false,
        discretionary: false,
        progressDivider: 1,
        begin: (res: any) => {
          totalBytes = res.contentLength ?? 0;
          const contentTypeHeader = Object.entries(res.headers ?? {}).find(
            ([name]) => name.toLowerCase() === 'content-type',
          )?.[1];
          if (typeof contentTypeHeader === 'string') contentType = contentTypeHeader;
          audioCacheStore.getState().setProgress({ ...progress, totalBytes });
        },
        progress: (res: any) => {
          const bytesWritten = res.bytesWritten ?? 0;
          totalBytes = res.contentLength ?? totalBytes;
          const p = totalBytes > 0 ? bytesWritten / totalBytes : 0;
          audioCacheStore.getState().setProgress({
            songId,
            cacheKey,
            progress: p,
            bytesCached: bytesWritten,
            totalBytes,
            status: 'downloading',
          });
          options.onProgress?.(p);
        },
      } as any);
      jobId = (job as any).jobId ?? -1;

      const abortHandler = () => {
        try { if (jobId !== -1) RNFS.stopDownload(jobId); } catch {}
      };
      if (effectiveSignal.aborted) abortHandler();
      else effectiveSignal.addEventListener?.('abort', abortHandler);

      const result: any = await (job as any).promise;
      try { effectiveSignal.removeEventListener?.('abort', abortHandler); } catch {}

      if (result.statusCode !== 200 && result.statusCode !== 206) {
        throw new Error(`HTTP ${result.statusCode}`);
      }
      if (selectedProfile && !isExpectedAudioMime(selectedProfile.format, contentType)) {
        throw new Error(
          `Server returned ${contentType || 'an unknown MIME type'} for ${selectedProfile.format}. Retry with Original quality.`,
        );
      }

      // Move tmp to final (atomic)
      if (await RNFS.exists(filePath)) await RNFS.unlink(filePath).catch(() => {});
      await RNFS.moveFile(tmpPath, filePath);

      const stat = await RNFS.stat(filePath);
      const bytesReceived = stat.size;

      const metadata: CacheMetadata = {
        songId,
        cacheKey,
        accountKey: this.subsonicService.getAccountKey() ?? undefined,
        profileId: selectedProfileId,
        title: '',
        artist: '',
        album: '',
        coverArt: '',
        duration: 0,
        contentType,
        size: stat.size,
        cachedAt: Date.now(),
        lastAccessed: Date.now(),
        accessCount: 1,
        isComplete: true,
        totalChunks: 1,
        cachedChunks: [0],
        filePath,
      };

      await this.saveMetadata(metadata);
      audioCacheStore.getState().setCacheMetadata(metadata);
      audioCacheStore.getState().setProgress({
        songId,
        cacheKey,
        progress: 1,
        bytesCached: bytesReceived,
        totalBytes: totalBytes || bytesReceived,
        status: 'completed',
      });

      options.onComplete?.(filePath);
      this.abortControllers.delete(cacheKey);
      return filePath;
    } catch (error) {
      // Cleanup tmp
      await RNFS.unlink(tmpPath).catch(() => {});
      if (error instanceof Error && (error.name === 'AbortError' || (effectiveSignal as any)?.aborted)) {
        audioCacheStore.getState().setProgress({
          songId,
          cacheKey,
          progress: 0,
          bytesCached: 0,
          totalBytes: 0,
          status: 'paused',
        });
      } else {
        audioCacheStore.getState().setProgress({
          songId,
          cacheKey,
          progress: 0,
          bytesCached: 0,
          totalBytes: 0,
          status: 'error',
          error: error instanceof Error ? error.message : 'Unknown error',
        });
        await this.deleteAudioFile(songId, cacheKey).catch(() => {});
      }
      this.abortControllers.delete(cacheKey);
      options.onError?.(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  async prefetchChunks(
    songId: string,
    chunkCount: number,
    chunkSize: number = 262144
  ): Promise<void> {
    const cacheKey = this.getCacheKey(songId);
    const selectedProfileId = this.subsonicService.getSelectedTranscodingProfileId();
    const selectedProfile = this.subsonicService.getSelectedTranscodingProfile();
    const streamUrl = this.getStreamUrl(songId);
    if (!streamUrl) {
      throw new Error('No stream URL available');
    }

    const existingMeta = await this.loadMetadata(songId, cacheKey);
    if (existingMeta?.isComplete) return;

    const abortController = new AbortController();
    this.abortControllers.set(`prefetch-${cacheKey}`, abortController);

    const filePath = this.getCacheFilePath(cacheKey);
    const tmpPath = `${filePath}.tmp`;
    try {
      const endByte = chunkCount * chunkSize - 1;
      await this.ensureCacheDirectory();
      if (await RNFS.exists(tmpPath)) await RNFS.unlink(tmpPath).catch(() => {});

      let contentType = '';
      const job: any = RNFS.downloadFile({
        fromUrl: streamUrl,
        toFile: tmpPath,
        headers: { Range: `bytes=0-${endByte}` },
        background: false,
        discretionary: false,
        begin: (res: any) => {
          const contentTypeHeader = Object.entries(res.headers ?? {}).find(
            ([name]) => name.toLowerCase() === 'content-type',
          )?.[1];
          if (typeof contentTypeHeader === 'string') contentType = contentTypeHeader;
        },
      } as any);

      const abortHandler = () => {
        try { RNFS.stopDownload(job.jobId); } catch {}
      };
      abortController.signal.addEventListener?.('abort', abortHandler);

      const result: any = await job.promise;
      try { abortController.signal.removeEventListener?.('abort', abortHandler); } catch {}

      if (result.statusCode !== 200 && result.statusCode !== 206) {
        throw new Error(`HTTP ${result.statusCode}`);
      }
      if (selectedProfile && !isExpectedAudioMime(selectedProfile.format, contentType)) {
        throw new Error(`Unexpected audio MIME type for ${selectedProfile.format}.`);
      }

      if (await RNFS.exists(filePath)) await RNFS.unlink(filePath).catch(() => {});
      await RNFS.moveFile(tmpPath, filePath);
      const stat = await RNFS.stat(filePath);
      const bytesReceived = stat.size;

      const metadata: CacheMetadata = {
        songId,
        cacheKey,
        accountKey: this.subsonicService.getAccountKey() ?? undefined,
        profileId: selectedProfileId,
        title: '',
        artist: '',
        album: '',
        coverArt: '',
        duration: 0,
        contentType,
        size: bytesReceived,
        cachedAt: Date.now(),
        lastAccessed: Date.now(),
        accessCount: 0,
        isComplete: false,
        totalChunks: Math.ceil((existingMeta?.size || bytesReceived) / chunkSize),
        cachedChunks: Array.from({ length: chunkCount }, (_, i) => i),
        filePath,
      };

      await this.saveMetadata(metadata);
      audioCacheStore.getState().setCacheMetadata(metadata);
    } catch (error) {
      await RNFS.unlink(tmpPath).catch(() => {});
      if (error instanceof Error && error.name !== 'AbortError') {
        console.error(`[AudioCacheService] Prefetch failed for ${songId}:`, error);
      }
      await this.deleteAudioFile(songId, cacheKey).catch(() => {});
    } finally {
      this.abortControllers.delete(`prefetch-${cacheKey}`);
    }
  }

  abortDownload(songId: string): void {
    const cacheKey = this.getCacheKey(songId);
    const controller = this.abortControllers.get(cacheKey);
    if (controller) {
      controller.abort();
      this.abortControllers.delete(cacheKey);
    }
    const prefetchController = this.abortControllers.get(`prefetch-${cacheKey}`);
    if (prefetchController) {
      prefetchController.abort();
      this.abortControllers.delete(`prefetch-${cacheKey}`);
    }
  }

  abortAllDownloads(): void {
    this.abortControllers.forEach((controller) => controller.abort());
    this.abortControllers.clear();
  }

  async getCachedFileUrl(songId: string): Promise<string | null> {
    const fileInfo = await this.getAudioFileInfo(songId);
    if (fileInfo.exists) {
      // Return file:// URL for local playback
      return Platform.OS === 'ios'
        ? `file://${fileInfo.filePath}`
        : fileInfo.filePath;
    }
    return null;
  }

  async getCacheSize(): Promise<number> {
    try {
      const files = await RNFS.readDir(CACHE_DIR);
      let totalSize = 0;
      for (const file of files) {
        if (file.isFile() && (file.name.endsWith('.cache') || file.name.endsWith('.meta.json'))) {
          totalSize += file.size;
        }
      }
      return totalSize;
    } catch {
      return 0;
    }
  }

  async getAvailableSpace(): Promise<number> {
    try {
      // Use RNFS to get free space
      const fsInfo = await RNFS.getFSInfo();
      return fsInfo.freeSpace;
    } catch {
      return 0;
    }
  }

  async updateCacheStatistics(): Promise<void> {
    const [totalSize, availableSpace] = await Promise.all([
      this.getCacheSize(),
      this.getAvailableSpace(),
    ]);
    audioCacheStore.getState().updateCacheSize(totalSize);
    audioCacheStore.getState().setAvailableSpace(availableSpace);
  }

  async checkAndEvictIfNeeded(): Promise<void> {
    const state = audioCacheStore.getState();
    const config = state.config;
    const totalSize = state.totalCacheSize;
    const availableSpace = state.availableSpace;

    // Check if we need to evict based on max size
    const maxSize = Math.min(
      config.maxSizeBytes,
      Math.floor(availableSpace * config.maxSizePercentage)
    );

    if (totalSize > maxSize) {
      const bytesNeeded = totalSize - maxSize + config.minFreeSpaceBytes;
      await this.evictLeastRecentlyUsed(bytesNeeded);
      await this.updateCacheStatistics();
    }

    // Also check minimum free space
    if (availableSpace < config.minFreeSpaceBytes) {
      const bytesNeeded = config.minFreeSpaceBytes - availableSpace + 104857600; // +100MB buffer
      await this.evictLeastRecentlyUsed(bytesNeeded);
      await this.updateCacheStatistics();
    }
  }

  private async evictLeastRecentlyUsed(bytesNeeded: number): Promise<void> {
    const store = audioCacheStore.getState();
    const metadataByKey = new Map(store.cache);
    const result = await store.evictLeastRecentlyUsed(bytesNeeded);
    await Promise.all(
      result.evictedSongs.map(cacheKey => {
        const metadata = metadataByKey.get(cacheKey);
        return metadata
          ? this.deleteAllCacheFiles(metadata.songId, cacheKey)
          : Promise.resolve();
      }),
    );
  }

  async evictSong(songIdOrCacheKey: string): Promise<boolean> {
    const store = audioCacheStore.getState();
    const explicitMetadata = store.cache.get(songIdOrCacheKey);
    const songId = explicitMetadata?.songId ?? songIdOrCacheKey;
    const cacheKey = explicitMetadata?.cacheKey ?? this.getCacheKey(songId);
    const metadata = explicitMetadata ?? store.cache.get(cacheKey) ?? store.cache.get(songId);
    try {
      await this.deleteAllCacheFiles(songId, cacheKey);
      if (metadata) await store.evictSong(metadata.cacheKey ?? cacheKey);
      await this.updateCacheStatistics();
      return true;
    } catch (error) {
      console.error(`[AudioCacheService] Failed to evict ${songId}:`, error);
      return false;
    }
  }

  async verifyCacheIntegrity(songId: string): Promise<boolean> {
    try {
      const cacheKey = this.getCacheKey(songId);
      const metadata = await this.loadMetadata(songId, cacheKey);
      if (!metadata) return false;
      if (!metadata.isComplete) return false;

      const fileInfo = await this.getAudioFileInfo(songId, cacheKey);
      if (!fileInfo.exists) return false;
      if (fileInfo.size !== metadata.size) return false;

      // Could add checksum verification here
      return true;
    } catch {
      return false;
    }
  }

  async repairCache(songId: string): Promise<boolean> {
    const cacheKey = this.getCacheKey(songId);
    await this.deleteAllCacheFiles(songId, cacheKey);
    audioCacheStore.getState().deleteCacheMetadata(cacheKey);
    audioCacheStore.getState().clearProgress(cacheKey);
    return true;
  }

  getNetworkState(): NetworkState {
    // This would ideally come from a network monitoring library
    // For now, return a default - the app should update this via NetInfo
    return audioCacheStore.getState().networkState;
  }

  setNetworkState(state: NetworkState): void {
    audioCacheStore.getState().setNetworkState(state);
  }

  canPrefetchOnCurrentNetwork(): boolean {
    const networkState = this.getNetworkState();
    const prefetchConfig = audioCacheStore.getState().prefetchConfig;

    if (!networkState.isConnected) return false;
    if (networkState.isMetered && !prefetchConfig.cellularAllowed) return false;
    return true;
  }

  async cleanupOrphanedMetadata(): Promise<number> {
    let cleaned = 0;
    try {
      const files = await RNFS.readDir(CACHE_DIR);
      const metaFiles = files.filter(f => f.name.endsWith('.meta.json'));
      const results = await Promise.all(
        metaFiles.map(async file => {
          let metadata: CacheMetadata | null = null;
          try {
            metadata = JSON.parse(await RNFS.readFile(file.path, 'utf8')) as CacheMetadata;
          } catch {}
          const cacheKey = metadata?.cacheKey;
          if (!cacheKey || !metadata) return 0;
          const audioFile = this.getCacheFilePath(cacheKey);
          const audioExists = await RNFS.exists(audioFile);
          if (metadata.isComplete && !audioExists) {
            await this.deleteMetadata(metadata.songId, cacheKey);
            audioCacheStore.getState().deleteCacheMetadata(cacheKey);
            return 1;
          }
          return 0;
        }),
      );
      cleaned = results.reduce<number>((total, count) => total + count, 0);
    } catch (error) {
      console.error('[AudioCacheService] Cleanup failed:', error);
    }
    return cleaned;
  }
}

export const audioCacheService = AudioCacheService.getInstance();
