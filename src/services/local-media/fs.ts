import * as ReactNative from 'react-native';
import RNFS from 'react-native-fs';

/**
 * Cross-platform file access for local media.
 *
 * Android folder picks produce `content://` tree URIs, which `react-native-fs`
 * cannot traverse. A tiny native module (LocalMediaModule) handles SAF
 * directories and ranged reads. Everywhere else, and for regular `file://`
 * paths, `react-native-fs` is used.
 */

export interface DirectoryEntry {
  uri: string;
  name: string;
  type: 'file' | 'directory';
  size: number;
  modifiedAt: number;
  mime?: string;
}

interface NativeLocalMediaModule {
  listDirectory(uri: string): Promise<DirectoryEntry[]>;
  readFileBase64(uri: string, offset: number, length: number): Promise<string>;
}

// Read these lazily from the namespace so partial React Native mocks in tests
// (which may omit Platform/NativeModules) do not crash module evaluation.
const nativeModules = (ReactNative as { NativeModules?: Record<string, unknown> })
  .NativeModules;
const isAndroid =
  (ReactNative as { Platform?: { OS?: string } }).Platform?.OS === 'android';

const nativeModule: NativeLocalMediaModule | null = isAndroid
  ? ((nativeModules?.LocalMediaModule as NativeLocalMediaModule | undefined) ??
    null)
  : null;

export function isContentUri(uri: string): boolean {
  return uri.startsWith('content://');
}

/** RNFS works with plain paths; image/track components need file:// URIs. */
export function toFileUri(path: string): string {
  if (
    path.startsWith('file://') ||
    path.startsWith('content://') ||
    path.startsWith('http://') ||
    path.startsWith('https://')
  ) {
    return path;
  }
  return `file://${path}`;
}

export function toFsPath(uri: string): string {
  return uri.startsWith('file://') ? decodeURIComponent(uri.slice('file://'.length)) : uri;
}

export async function listDirectory(uri: string): Promise<DirectoryEntry[]> {
  if (isContentUri(uri)) {
    if (!nativeModule?.listDirectory) {
      throw new Error('Local folder access is not available on this build.');
    }
    const entries = await nativeModule.listDirectory(uri);
    return (entries ?? []).map(entry => ({
      ...entry,
      size: Number(entry.size) || 0,
      modifiedAt: Number(entry.modifiedAt) || 0,
    }));
  }

  const items = await RNFS.readDir(toFsPath(uri));
  return items.map(item => ({
    uri: toFileUri(item.path),
    name: item.name,
    type: item.isDirectory() ? 'directory' : 'file',
    size: Number(item.size) || 0,
    modifiedAt: item.mtime ? new Date(item.mtime).getTime() : 0,
  }));
}

export async function readFileBase64(
  uri: string,
  offset: number,
  length: number,
): Promise<string> {
  if (length <= 0) return '';

  if (isContentUri(uri)) {
    if (!nativeModule?.readFileBase64) {
      throw new Error('Local folder access is not available on this build.');
    }
    return nativeModule.readFileBase64(uri, offset, length);
  }

  return RNFS.read(toFsPath(uri), length, offset, 'base64');
}
