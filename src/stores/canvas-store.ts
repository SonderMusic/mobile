/**
 * Canvas preferences, persisted through the app's MMKV settings store.
 *
 * Mirrors Convx's `CanvasThumbnailAnimationKey` / `CanvasSourceKey`
 * (`constants/PreferenceKeys.kt`). Spotify and Convx/YouTube sources are not
 * exposed because Sonder has no web-player session for either.
 */

import { create } from 'zustand';
import type { CanvasSource } from '../services/canvas/types';
import { isCanvasSource } from '../services/canvas/types';
import { getItem, setItem, STORES } from '../utils/storage';

const CANVAS_ENABLED_KEY = 'canvas-enabled';
const CANVAS_SOURCE_KEY = 'canvas-source';

function readEnabled(): boolean {
  return getItem<boolean>(STORES.SETTINGS, CANVAS_ENABLED_KEY) ?? true;
}

function readSource(): CanvasSource {
  const value = getItem<string>(STORES.SETTINGS, CANVAS_SOURCE_KEY);
  return isCanvasSource(value) ? value : 'auto';
}

interface CanvasPreferencesState {
  enabled: boolean;
  source: CanvasSource;
  setEnabled: (enabled: boolean) => void;
  setSource: (source: CanvasSource) => void;
}

export const useCanvasPreferences = create<CanvasPreferencesState>(set => ({
  enabled: readEnabled(),
  source: readSource(),
  setEnabled: enabled => {
    setItem(STORES.SETTINGS, CANVAS_ENABLED_KEY, enabled);
    set({ enabled });
  },
  setSource: source => {
    setItem(STORES.SETTINGS, CANVAS_SOURCE_KEY, source);
    set({ source });
  },
}));
