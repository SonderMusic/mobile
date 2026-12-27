import { createMMKV } from 'react-native-mmkv';
import packageJson from '../../package.json';

export const storage = createMMKV();

export const CURRENT_APP_VERSION = packageJson.version || '1.0.0';
export const APP_VERSION_STORAGE_KEY = 'last_seen_app_version';

export const STORES = {
  FAVOURITES: 'favourites',
  SAVED_STATIONS: 'saved-stations',
  SETTINGS: 'settings',
  HISTORY: 'history',
  ALARMS: 'alarms',
  EQUALIZER: 'equalizer',
  RECORDINGS: 'recordings',
  CURATIONS: 'curations',
  BACKGROUNDS: 'backgrounds',
  SUBSONIC_SERVICE: 'subsonic-service',
  CARHOME_SLOTS: 'carhome-slots',
  NAVILOAD_CREDENTIALS: 'naviload-credentials',
  SPOTIFY_TRANSFER: 'spotify-transfer',
  OFFLINE_DOWNLOADS: 'offline-downloads',
  APP_VERSION: 'app-version',
  PIXABAY: 'pixabay',
  CANVAS: 'canvas',
} as const;

export type StoreKey = (typeof STORES)[keyof typeof STORES];

function setItem(
  store: StoreKey,
  key: string,
  value: unknown,
) {
  const fullKey = `${store}:${key}`;
  try {
    storage.set(fullKey, JSON.stringify(value));
  } catch (error) {
    console.error(
      `Failed to set item in store ${store} with key ${key}:`,
      error,
    );
    throw error;
  }
}

function getItem<T>(store: StoreKey, key: string): T | null {
  const fullKey = `${store}:${key}`;
  try {
    const value = storage.getString(fullKey);
    return value ? (JSON.parse(value) as T) : null;
  } catch (error) {
    console.error(
      `Failed to get item from store ${store} with key ${key}:`,
      error,
    );
    throw error;
  }
}

function deleteItem(store: StoreKey, key: string) {
  const fullKey = `${store}:${key}`;
  try {
    storage.remove(fullKey);
  } catch (error) {
    console.error(
      `Failed to delete item from store ${store} with key ${key}:`,
      error,
    );
    throw error;
  }
}

/**
 * Returns the stored app version last acknowledged by the user.
 */
function getStoredAppVersion(): string | null {
  return getItem<string>(STORES.APP_VERSION, APP_VERSION_STORAGE_KEY);
}

/**
 * Updates the stored app version to mark that the changelog has been acknowledged.
 */
function setStoredAppVersion(version: string = CURRENT_APP_VERSION): void {
  setItem(STORES.APP_VERSION, APP_VERSION_STORAGE_KEY, version);
}

/**
 * Checks whether the app has updated since the last stored version.
 * Returns information on whether an update happened, the previous version, and current version.
 */
function checkAppVersionUpdate(): {
  isUpdated: boolean;
  previousVersion: string | null;
  currentVersion: string;
} {
  const storedVersion = getStoredAppVersion();
  const currentVersion = CURRENT_APP_VERSION;
  const setupDone = getItem<boolean>(STORES.SETTINGS, 'app-setup-completed');

  // An update is detected if the user has completed setup and their stored version differs from current.
  const isUpdated = setupDone ? storedVersion !== currentVersion : false;

  return {
    isUpdated,
    previousVersion: storedVersion,
    currentVersion,
  };
}

export {
  setItem,
  getItem,
  deleteItem,
  getStoredAppVersion,
  setStoredAppVersion,
  checkAppVersionUpdate,
};
