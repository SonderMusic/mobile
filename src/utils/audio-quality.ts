export type AudioQualityTier = 'hires-lossless' | 'cd-quality' | 'below-cd';

export interface AudioQualityMetadata {
  suffix?: string | null;
  contentType?: string | null;
  bitDepth?: number | null;
  samplingRate?: number | null;
}

export const AUDIO_QUALITY_COLORS: Record<AudioQualityTier, string> = {
  'hires-lossless': '#c2af00',
  'cd-quality': '#7DD3FC',
  // React Native's native color parser does not support oklch(); this is the
  // sRGB equivalent of oklch(0.65 0.135 40).
  'below-cd': '#D36F4C',
};

const LOSSLESS_FORMATS = new Set([
  'aif',
  'aiff',
  'alac',
  'ape',
  'caf',
  'dff',
  'dsf',
  'flac',
  'pcm',
  'tak',
  'tta',
  'wav',
  'wave',
  'wv',
  'wavpack',
]);

const LOSSY_FORMATS = new Set([
  '3gp',
  'aac',
  'amr',
  'mp2',
  'mp3',
  'oga',
  'ogg',
  'opus',
  'webm',
  'wma',
]);

function isLosslessFormat(suffix: string, contentType: string): boolean {
  return (
    LOSSLESS_FORMATS.has(suffix) ||
    /audio\/(?:flac|x-flac|wav|x-wav|aiff|alac|ape|wavpack|x-wavpack|dsf|x-dsf|x-dff|pcm)/.test(
      contentType,
    )
  );
}

function isLossyFormat(suffix: string, contentType: string): boolean {
  return (
    LOSSY_FORMATS.has(suffix) ||
    /audio\/(?:mpeg|mp3|aac|opus|ogg|vorbis|amr|3gpp|webm|x-ms-wma)/.test(
      contentType,
    )
  );
}

export function getAudioQualityTier(
  song: AudioQualityMetadata | null | undefined,
): AudioQualityTier | null {
  if (!song) return null;

  const suffix = (song.suffix ?? '').trim().toLowerCase().replace(/^\./, '');
  const contentType = (song.contentType ?? '').trim().toLowerCase();
  const bitDepth = Number(song.bitDepth ?? 0);
  const samplingRate = Number(song.samplingRate ?? 0);

  if (isLosslessFormat(suffix, contentType)) {
    if (bitDepth > 16 || samplingRate > 44100) return 'hires-lossless';
    if (bitDepth === 16 && samplingRate === 44100) return 'cd-quality';
    if (bitDepth > 0 && samplingRate > 0) return 'below-cd';
    return null;
  }

  return isLossyFormat(suffix, contentType) ? 'below-cd' : null;
}
