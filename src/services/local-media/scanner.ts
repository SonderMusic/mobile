import RNFS from 'react-native-fs';
import type { LocalMediaFolder, LocalTrackRow, ScannedAudioFile } from '../../types/local-media';
import { listDirectory, toFileUri, type DirectoryEntry } from './fs';
import {
  localSongIdForUri,
  readAudioMetadata,
  resolveTrackMetadata,
  type ExtractedArtwork,
} from './metadata';
import {
  deleteMissingTracks,
  getTrackFingerprints,
  markTrackSeen,
  setFolderScanned,
  upsertTrack,
} from './database';

const AUDIO_EXTENSIONS = new Set([
  'mp3',
  'flac',
  'm4a',
  'm4b',
  'mp4',
  'aac',
  'ogg',
  'oga',
  'opus',
  'wav',
  'wave',
]);

const COVER_NAMES = [
  'cover',
  'folder',
  'front',
  'album',
  'artwork',
  'albumart',
  'albumartsmall',
];

const ARTWORK_DIR = `${RNFS.DocumentDirectoryPath}/local_media_artwork`;
const MAX_DEPTH = 32;
const PARSE_CONCURRENCY = 3;

export interface ScanProgress {
  folderName: string;
  processed: number;
  total: number;
}

export interface ScanResult {
  scanned: number;
  skipped: number;
  removed: number;
  failedFolders: string[];
  failedFiles: number;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function isAudioFile(name: string): boolean {
  return AUDIO_EXTENSIONS.has(extensionOf(name));
}

function isHidden(name: string): boolean {
  return name.startsWith('.') || name.startsWith('._');
}

function findFolderArt(entries: DirectoryEntry[]): DirectoryEntry | null {
  const images = entries.filter(entry => {
    if (entry.type !== 'file') return false;
    const extension = extensionOf(entry.name);
    return extension === 'jpg' || extension === 'jpeg' || extension === 'png' || extension === 'webp';
  });
  if (!images.length) return null;

  for (const base of COVER_NAMES) {
    const match = images.find(
      entry => entry.name.replace(/\.[^.]+$/, '').toLowerCase() === base,
    );
    if (match) return match;
  }
  return images[0];
}

async function collectAudioFiles(
  directoryUri: string,
  relativeDir: string,
  depth: number,
): Promise<ScannedAudioFile[]> {
  if (depth > MAX_DEPTH) return [];

  const entries = await listDirectory(directoryUri);
  const folderArt = findFolderArt(entries);
  const files: ScannedAudioFile[] = [];

  for (const entry of entries) {
    if (isHidden(entry.name)) continue;

    if (entry.type === 'directory') {
      try {
        const nested = await collectAudioFiles(
          entry.uri,
          relativeDir ? `${relativeDir}/${entry.name}` : entry.name,
          depth + 1,
        );
        files.push(...nested);
      } catch (error) {
        // One unreadable subfolder should not hide the rest of the tree.
        console.warn(
          `[LocalMedia] Skipping unreadable folder ${entry.name}:`,
          error,
        );
      }
      continue;
    }

    if (!isAudioFile(entry.name)) continue;
    files.push({
      uri: entry.uri,
      name: entry.name,
      relativePath: relativeDir ? `${relativeDir}/${entry.name}` : entry.name,
      size: entry.size,
      modifiedAt: entry.modifiedAt,
      artworkUri: folderArt ? folderArt.uri : null,
    });
  }

  return files;
}

async function mapWithConcurrency<T>(
  items: T[],
  limit: number,
  task: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      await task(items[index], index);
    }
  });
  await Promise.all(workers);
}

function bytesToBase64(bytes: Uint8Array): string {
  const btoaFn = (globalThis as { btoa?: (value: string) => string }).btoa;
  let binary = '';
  // Small enough for Hermes' argument limit when spreading into fromCharCode.
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  if (btoaFn) return btoaFn(binary);

  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  for (let i = 0; i < binary.length; i += 3) {
    const a = binary.charCodeAt(i);
    const b = i + 1 < binary.length ? binary.charCodeAt(i + 1) : 0;
    const c = i + 2 < binary.length ? binary.charCodeAt(i + 2) : 0;
    result += alphabet[a >> 2];
    result += alphabet[((a & 0x03) << 4) | (b >> 4)];
    result += i + 1 < binary.length ? alphabet[((b & 0x0f) << 2) | (c >> 6)] : '=';
    result += i + 2 < binary.length ? alphabet[c & 0x3f] : '=';
  }
  return result;
}

async function saveArtwork(artwork: ExtractedArtwork): Promise<string | null> {
  try {
    let hash = 2166136261;
    for (let i = 0; i < artwork.data.length; i++) {
      hash ^= artwork.data[i];
      hash = Math.imul(hash, 16777619);
    }
    const extension = artwork.mime.includes('png')
      ? 'png'
      : artwork.mime.includes('webp')
      ? 'webp'
      : 'jpg';
    const path = `${ARTWORK_DIR}/${(hash >>> 0).toString(16)}.${extension}`;

    if (!(await RNFS.exists(ARTWORK_DIR))) {
      await RNFS.mkdir(ARTWORK_DIR);
    }
    if (!(await RNFS.exists(path))) {
      await RNFS.writeFile(path, bytesToBase64(artwork.data), 'base64');
    }
    return toFileUri(path);
  } catch (error) {
    console.warn('[LocalMedia] Failed to cache artwork:', error);
    return null;
  }
}

function parentFolderName(relativePath: string, rootName: string): string {
  const parts = relativePath.split('/');
  return parts.length > 1 ? parts[parts.length - 2] : rootName;
}

export async function scanLocalMedia(
  folders: LocalMediaFolder[],
  onProgress?: (progress: ScanProgress) => void,
): Promise<ScanResult> {
  const result: ScanResult = {
    scanned: 0,
    skipped: 0,
    removed: 0,
    failedFolders: [],
    failedFiles: 0,
  };

  for (const folder of folders) {
    let files: ScannedAudioFile[];
    try {
      files = await collectAudioFiles(folder.uri, '', 0);
    } catch (error) {
      console.warn(`[LocalMedia] Failed to scan folder ${folder.name}:`, error);
      result.failedFolders.push(folder.name);
      continue;
    }

    // An empty folder is valid – deleting every track from it should empty
    // the index rather than be treated as a failure.
    const scanStartedAt = Date.now();
    const fingerprints = await getTrackFingerprints(folder.uri);

    onProgress?.({ folderName: folder.name, processed: 0, total: files.length });

    let processed = 0;
    let lastReported = 0;
    await mapWithConcurrency(files, PARSE_CONCURRENCY, async file => {
      try {
        const existing = fingerprints.get(file.uri);
        const id = localSongIdForUri(file.uri);

        if (
          existing &&
          existing.size === file.size &&
          existing.modifiedAt === file.modifiedAt
        ) {
          await markTrackSeen(id, scanStartedAt);
          result.skipped++;
        } else {
          const raw = await readAudioMetadata(file.uri, file.size, file.name);
          const metadata = resolveTrackMetadata(
            raw,
            file.name,
            parentFolderName(file.relativePath, folder.name),
          );
          const embeddedArtwork = raw.artwork ? await saveArtwork(raw.artwork) : null;

          const track: LocalTrackRow = {
            id,
            uri: file.uri,
            folderUri: folder.uri,
            relativePath: file.relativePath,
            title: metadata.title,
            artist: metadata.artist,
            album: metadata.album,
            albumArtist: metadata.albumArtist,
            track: metadata.track,
            disc: metadata.disc,
            year: metadata.year,
            duration: metadata.duration,
            genre: metadata.genre,
            fileType: metadata.fileType,
            bitDepth: metadata.bitDepth,
            sampleRate: metadata.sampleRate,
            bitrate: metadata.bitrate,
            artworkUri: embeddedArtwork ?? file.artworkUri,
            size: file.size,
            modifiedAt: file.modifiedAt,
            addedAt: scanStartedAt,
            lastSeenAt: scanStartedAt,
          };

          await upsertTrack(track);
          result.scanned++;
        }
      } catch (error) {
        console.warn('[LocalMedia] Failed to index', file.relativePath, error);
        result.failedFiles++;
      } finally {
        processed++;
        const now = Date.now();
        if (now - lastReported > 120 || processed === files.length) {
          lastReported = now;
          onProgress?.({
            folderName: folder.name,
            processed,
            total: files.length,
          });
        }
      }
    });

    result.removed += await deleteMissingTracks(folder.uri, scanStartedAt);
    await setFolderScanned(folder.uri, Date.now());
  }

  return result;
}
