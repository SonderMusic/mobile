export type TranscodingFormat = 'opus' | 'mp3' | 'aac' | 'ogg' | 'flac16';

export type TranscodingDiscoveryStatus =
  | 'checking'
  | 'ready'
  | 'none'
  | 'unavailable';

export interface TranscodingProfile {
  /** Stable identity derived from the server-reported format and bitrate. */
  id: string;
  format: TranscodingFormat;
  /** Reported bitrate in kbps; absent when the server does not report one. */
  rateKbps?: number;
  serverDefault: boolean;
}

export interface TranscodingDiscovery {
  status: TranscodingDiscoveryStatus;
  profiles: TranscodingProfile[];
  source?: 'navidrome' | 'opensubsonic';
  reason?: 'unsupported' | 'no-sample' | 'request-failed';
  discoveredAt?: number;
}

export const ORIGINAL_TRANSCODING_PROFILE_ID = 'original';

export const LOW_TRANSCODING_BITRATES = [
  24, 32, 48, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
] as const;

export type LowTranscodingBitrate = (typeof LOW_TRANSCODING_BITRATES)[number];

export function isLowTranscodingBitrate(
  value: number,
): value is LowTranscodingBitrate {
  return LOW_TRANSCODING_BITRATES.some(rate => rate === value);
}

export function createTranscodingProfileId(
  format: TranscodingFormat,
  rateKbps?: number,
): string {
  return `${format}:${rateKbps && rateKbps > 0 ? rateKbps : 'server'}`;
}

export function resolveDataSaverTranscodingProfile(
  profiles: readonly TranscodingProfile[],
  selectedProfile: TranscodingProfile | null,
): TranscodingProfile | null {
  const lossyProfiles = profiles.filter(profile => profile.format !== 'flac16');
  if (lossyProfiles.length === 0) return null;

  const selectedLossyProfile =
    selectedProfile &&
    selectedProfile.format !== 'flac16' &&
    lossyProfiles.some(profile => profile.format === selectedProfile.format)
      ? selectedProfile
      : null;
  const sourceProfile =
    selectedLossyProfile ??
    lossyProfiles.find(profile => profile.format === 'opus') ??
    lossyProfiles.find(profile => profile.serverDefault) ??
    lossyProfiles[0];
  const rateKbps = selectedLossyProfile?.rateKbps ?? 96;

  return {
    id: createTranscodingProfileId(sourceProfile.format, rateKbps),
    format: sourceProfile.format,
    rateKbps,
    serverDefault:
      sourceProfile.serverDefault && sourceProfile.rateKbps === rateKbps,
  };
}

export function isTranscodingFormat(
  value: unknown,
): value is TranscodingFormat {
  return (
    value === 'opus' ||
    value === 'mp3' ||
    value === 'aac' ||
    value === 'ogg' ||
    value === 'flac16'
  );
}
