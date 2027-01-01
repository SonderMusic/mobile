import {
  isAudioEnhancementAvailable,
  type AudioEnhancement,
  type EnhancementMode,
} from '@dablulite/rn-audio-stream';
import { getItem, setItem, STORES } from './storage';

const ENABLED = 'audio-player-enhancement';
const MODE = 'audio-player-enhancement-mode';
const BIT_PERFECT = 'audio-player-bit-perfect';

export const enhancementModes = [
  { id: 'adaptive', label: 'Adaptive', detail: 'Adjusts to bitrate and brightness' },
  { id: 'subtle', label: 'Subtle', detail: 'A light touch for higher bitrates' },
  { id: 'balanced', label: 'Balanced', detail: 'Moderate enhancement at any bitrate' },
  { id: 'strong', label: 'Strong', detail: 'More pronounced changes for low bitrates' },
] as const;

export interface EnhancementSettings {
  enhancementEnabled: boolean;
  enhancementMode: EnhancementMode;
  bitPerfectEnabled: boolean;
}

export function readEnhancementSettings(): EnhancementSettings {
  const saved = getItem<string>(STORES.SETTINGS, MODE);
  return {
    enhancementEnabled: getItem<boolean>(STORES.SETTINGS, ENABLED) === true,
    enhancementMode: enhancementModes.find(mode => mode.id === saved)?.id ?? 'adaptive',
    bitPerfectEnabled: getItem<boolean>(STORES.SETTINGS, BIT_PERFECT) === true,
  };
}

export function saveEnhancementSettings(settings: EnhancementSettings) {
  setItem(STORES.SETTINGS, ENABLED, settings.enhancementEnabled);
  setItem(STORES.SETTINGS, MODE, settings.enhancementMode);
  setItem(STORES.SETTINGS, BIT_PERFECT, settings.bitPerfectEnabled);
}

export function enhancementOptions(settings: EnhancementSettings): AudioEnhancement {
  return {
    enabled: settings.enhancementEnabled && isAudioEnhancementAvailable(),
    mode: settings.enhancementMode,
    lossyOnly: true,
    bitPerfect: settings.bitPerfectEnabled,
  };
}
