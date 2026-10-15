import RNFS from 'react-native-fs';

/**
 * Generates a consistent, safe identifier for a Subsonic account.
 */
export function getAccountKey(serverUrl: string, username: string): string {
  const cleanServer = (serverUrl || '').trim().toLowerCase().replace(/\/+$/, '');
  const cleanUser = (username || '').trim().toLowerCase();
  const raw = `${cleanServer}:${cleanUser}`;

  // Simple, deterministic fnv1a-like hash for string safety across Node/RN without native crypto dependency
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  const hexHash = (hash >>> 0).toString(16).padStart(8, '0');

  // Sanitize username for readability in path
  const sanitizedUser = cleanUser.replace(/[^a-z0-9_-]/gi, '_') || 'user';
  return `${sanitizedUser}_${hexHash}`;
}

export function getOfflineBaseDir(): string {
  return `${RNFS.DocumentDirectoryPath}/offline_music`;
}

export function getAccountOfflineDir(accountKey: string): string {
  return `${getOfflineBaseDir()}/${accountKey}`;
}

export function getAudioDir(accountKey: string): string {
  return `${getAccountOfflineDir(accountKey)}/audio`;
}

export function getArtworkDir(accountKey: string): string {
  return `${getAccountOfflineDir(accountKey)}/artwork`;
}

export function sanitizeFileName(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function getAudioFilePath(accountKey: string, songId: string): string {
  return `${getAudioDir(accountKey)}/${sanitizeFileName(songId)}.mp3`;
}

export function getArtworkFilePath(accountKey: string, coverArtId: string): string {
  return `${getArtworkDir(accountKey)}/${sanitizeFileName(coverArtId)}.jpg`;
}

export function getManifestFilePath(accountKey: string): string {
  return `${getAccountOfflineDir(accountKey)}/manifest.json`;
}

/**
 * Normalizes a local filesystem path to a URI compatible with React Native's Image component.
 * On both iOS and Android, React Native requires file:// scheme for local files.
 */
export function toLocalImageUri(path: string | undefined | null): string | null {
  if (!path) return null;
  return path.startsWith('file://') ? path : `file://${path}`;
}
