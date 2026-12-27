import { create } from 'zustand';
import { AppState } from 'react-native';
import type { LocalMediaFolder, LocalTrackRow } from '../types/local-media';
import { getItem, setItem, STORES } from '../utils/storage';
import {
  LOCAL_MEDIA_ENABLED_KEY,
  LOCAL_MEDIA_LAST_SCAN_KEY,
  LOCAL_MEDIA_SCAN_INTERVAL_MS,
} from '../utils/local-media';
import {
  getFolders,
  getTracks,
  removeFolder as removeFolderFromDb,
  upsertFolder,
} from '../services/local-media/database';
import { scanLocalMedia, type ScanProgress } from '../services/local-media/scanner';

interface LocalMediaState {
  initialized: boolean;
  enabled: boolean;
  folders: LocalMediaFolder[];
  tracks: LocalTrackRow[];
  scanning: boolean;
  scanProgress: ScanProgress | null;
  lastScanAt: number | null;
  error: string | null;

  initialize: () => Promise<void>;
  refresh: () => Promise<void>;
  setEnabled: (enabled: boolean) => Promise<void>;
  addFolder: (uri: string, name: string) => Promise<void>;
  removeFolder: (uri: string) => Promise<void>;
  scan: () => Promise<void>;
  scanIfDue: () => Promise<void>;
  clearError: () => void;
}

let initializePromise: Promise<void> | null = null;
let activeScan: Promise<void> | null = null;

function readEnabled(): boolean {
  try {
    return getItem<boolean>(STORES.SETTINGS, LOCAL_MEDIA_ENABLED_KEY) === true;
  } catch {
    return false;
  }
}

function readLastScanAt(): number | null {
  try {
    return getItem<number>(STORES.SETTINGS, LOCAL_MEDIA_LAST_SCAN_KEY);
  } catch {
    return null;
  }
}

function persistScanTime(timestamp: number) {
  try {
    setItem(STORES.SETTINGS, LOCAL_MEDIA_LAST_SCAN_KEY, timestamp);
  } catch (error) {
    console.warn('[LocalMedia] Failed to persist scan time:', error);
  }
}

export const useLocalMediaStore = create<LocalMediaState>((set, get) => ({
  initialized: false,
  enabled: false,
  folders: [],
  tracks: [],
  scanning: false,
  scanProgress: null,
  lastScanAt: null,
  error: null,

  initialize: async () => {
    if (get().initialized) return;
    if (initializePromise) return initializePromise;

    initializePromise = (async () => {
      const enabled = readEnabled();
      const lastScanAt = readLastScanAt();
      set({ enabled, lastScanAt });

      try {
        const [folders, tracks] = await Promise.all([getFolders(), getTracks()]);
        set({ folders, tracks });
      } catch (error) {
        console.warn('[LocalMedia] Failed to load index:', error);
        set({
          error:
            error instanceof Error
              ? error.message
              : 'Failed to open the local media library.',
        });
      } finally {
        set({ initialized: true });
      }

      if (enabled) {
        await get().scanIfDue();
      }
    })().finally(() => {
      initializePromise = null;
    });

    return initializePromise;
  },

  refresh: async () => {
    try {
      const [folders, tracks] = await Promise.all([getFolders(), getTracks()]);
      set({ folders, tracks });
    } catch (error) {
      console.warn('[LocalMedia] Failed to refresh index:', error);
    }
  },

  setEnabled: async (enabled: boolean) => {
    set({ enabled });
    try {
      setItem(STORES.SETTINGS, LOCAL_MEDIA_ENABLED_KEY, enabled);
    } catch (error) {
      console.warn('[LocalMedia] Failed to persist preference:', error);
    }

    if (!enabled) {
      set({ scanProgress: null });
      return;
    }

    await get().refresh();
    get().scanIfDue().catch(() => undefined);
  },

  addFolder: async (uri, name) => {
    const folder: LocalMediaFolder = {
      uri,
      name: name || 'Music folder',
      addedAt: Date.now(),
      lastScannedAt: null,
    };

    try {
      await upsertFolder(folder);
      await get().refresh();
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to add folder.',
      });
      throw error;
    }

    // A newly added folder should appear with songs as soon as possible.
    get().scan().catch(() => undefined);
  },

  removeFolder: async uri => {
    try {
      await removeFolderFromDb(uri);
      await get().refresh();
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to remove folder.',
      });
      throw error;
    }
  },

  scan: async () => {
    if (activeScan) return activeScan;
    const { folders, enabled } = get();
    if (!enabled || folders.length === 0) return;

    activeScan = (async () => {
      set({ scanning: true, error: null, scanProgress: null });
      try {
        const result = await scanLocalMedia(folders, progress => {
          set({ scanProgress: progress });
        });

        const timestamp = Date.now();
        persistScanTime(timestamp);
        set({ lastScanAt: timestamp });

        if (result.failedFolders.length) {
          set({
            error: `Could not read: ${result.failedFolders.join(', ')}. Check folder permissions.`,
          });
        }

        await get().refresh();
      } catch (error) {
        console.warn('[LocalMedia] Scan failed:', error);
        set({
          error: error instanceof Error ? error.message : 'Failed to scan music folders.',
        });
      } finally {
        set({ scanning: false, scanProgress: null });
      }
    })().finally(() => {
      activeScan = null;
    });

    return activeScan;
  },

  scanIfDue: async () => {
    const { enabled, folders, lastScanAt, scanning } = get();
    if (!enabled || scanning || folders.length === 0) return;

    const due =
      lastScanAt === null || Date.now() - lastScanAt >= LOCAL_MEDIA_SCAN_INTERVAL_MS;
    if (!due) return;

    await get().scan();
  },

  clearError: () => set({ error: null }),
}));

export function isLocalMediaReady(): boolean {
  const state = useLocalMediaStore.getState();
  return state.initialized && state.enabled;
}

/**
 * Starts the index, then keeps it fresh:
 *  - immediately when the app returns to the foreground if the last scan is old
 *  - every minute while foregrounded (cheap: the due check exits right away)
 */
export function setupLocalMediaAutoScan(): () => void {
  const store = useLocalMediaStore.getState();
  store.initialize().catch(() => undefined);

  const appStateSubscription = AppState.addEventListener('change', state => {
    if (state === 'active') {
      useLocalMediaStore.getState().scanIfDue().catch(() => undefined);
    }
  });

  const interval = setInterval(() => {
    if (AppState.currentState === 'active') {
      useLocalMediaStore.getState().scanIfDue().catch(() => undefined);
    }
  }, 60 * 1000);

  return () => {
    appStateSubscription.remove();
    clearInterval(interval);
  };
}
