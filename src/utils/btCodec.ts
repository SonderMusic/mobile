import { NativeModules } from 'react-native';
const { BtCodecModule } = NativeModules;

export type CodecInfo = {
  /** Runtime codec type reported by the stack (vendor values are device-specific). */
  codecType: number;
  /** Normalized runtime name, e.g. `LHDC V5`, `LDAC`, `aptX Adaptive`. */
  codecName?: string;
  /** `BluetoothCodecType.getCodecId()` when the build exposes the extended type. */
  codecId?: number;
  /** True when the codec has no AOSP `SOURCE_CODEC_TYPE_*` constant. */
  vendor?: boolean;
  /** Actual rate in Hz (e.g. 96000), decoded from the A2DP bit mask. */
  sampleRate: number;
  /** Actual bit depth (e.g. 24), decoded from the A2DP bit mask. */
  bitsPerSample: number;
  /** Raw `BluetoothCodecConfig` channel-mode mask (1 = mono, 2 = stereo). */
  channelMode?: number;
  /** True while a LE Audio headset owns the output — codec switching is blocked. */
  leAudioActive?: boolean;
};

/** One codec's capability entry for the connected device. */
export type CodecCapability = {
  /** Runtime codec type reported by the stack (vendor values are device-specific). */
  codecType: number;
  /** Normalized runtime name, e.g. `LHDC V5`. */
  codecName?: string;
  /** `BluetoothCodecType.getCodecId()` when the build exposes the extended type. */
  codecId?: number;
  /** True when the codec has no AOSP `SOURCE_CODEC_TYPE_*` constant. */
  vendor?: boolean;
  sampleRates: number[]; // Hz
  bitsPerSample: number[]; // bit depths
  channelModes: number[]; // masks (1 = mono, 2 = stereo)
  sampleRateMask: number;
  bitsPerSampleMask: number;
  channelModeMask: number;
};

export type CodecCapabilities = {
  connected: boolean;
  supported: boolean;
  leAudioActive: boolean;
  /** Active codec type, or -1 when nothing is connected. */
  currentCodecType: number;
  /** Normalized name of the active codec, when connected. */
  currentCodecName?: string;
  /** What this headset can select *right now* — use this for any picker UI. */
  selectable: CodecCapability[];
  /** What the phone/stack supports in general (diagnostics). */
  local: CodecCapability[];
};

export type ApplyCodecResult = {
  /** A config was pushed to the headset. */
  applied: boolean;
  /** Read-back 250 ms later actually reports the requested format. */
  verified: boolean;
  /** plain | primer | two-step | hop | none */
  strategy: string;
  /** Present when nothing was pushed: LE_AUDIO | NO_CAPABILITIES | UNSUPPORTED_FORMAT |
   *  UNCHANGED | CANCELLED */
  skipped?: string;
  codecType?: number;
  codecName?: string;
  sampleRate?: number; // Hz as reported by the device
  bitsPerSample?: number; // bit depth as reported by the device
};

/** Normalize `LHDC V5` / `lhdcv5` / `lhdc-v5` to the same lookup key. */
export const normalizeCodecName = (name?: string | null): string =>
  (name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
    .replace(/v(?=\d)/g, '');

/**
 * Find a codec advertised by the connected device by name. The returned
 * `codecType` is the runtime value to use for that codec — never a constant.
 * Prefers the selectable list (device supports it right now) over local caps.
 */
export const findCodecByName = (
  capabilities: CodecCapabilities | null | undefined,
  name: string,
): CodecCapability | undefined => {
  const wanted = normalizeCodecName(name);
  if (!wanted) return undefined;
  const matches = (codec: CodecCapability) =>
    normalizeCodecName(codec.codecName) === wanted;
  return (
    capabilities?.selectable.find(matches) ?? capabilities?.local.find(matches)
  );
};

/** Runtime `codecType` for a codec name, or `undefined` when not advertised. */
export const getCodecType = (
  capabilities: CodecCapabilities | null | undefined,
  name: string,
): number | undefined => findCodecByName(capabilities, name)?.codecType;

export const BtCodec = {
  connect: (): Promise<boolean> => BtCodecModule.connect(),
  getCurrentCodecInfo: (): Promise<CodecInfo> => BtCodecModule.getCurrentCodecInfo(),
  getCodecCapabilities: (): Promise<CodecCapabilities> =>
    BtCodecModule.getCodecCapabilities(),
  /**
   * Runtime `codecType` for a codec name advertised by the connected device
   * (e.g. `LHDC V5`). Undefined when the stack did not advertise it — never
   * guess a constant, vendor types are device-specific.
   */
  getCodecTypeForName: async (name: string): Promise<number | undefined> => {
    const capabilities: CodecCapabilities =
      await BtCodecModule.getCodecCapabilities();
    return getCodecType(capabilities, name);
  },
  /**
   * Switch the active codec's sample rate / bit depth to the given *track* values
   * (e.g. 96000 / 24). Only ever applies when the currently active codec advertises
   * them — it never switches codec type.
   */
  applyPreferredParams: (
    sampleRate: number,
    bitsPerSample: number,
  ): Promise<ApplyCodecResult> => BtCodecModule.applyPreferredParams(sampleRate, bitsPerSample),
};

export type SongCodecParams = {
  sampleRate?: number | null;
  bitDepth?: number | null;
};

export const getSongCodecParams = (
  song?: SongCodecParams | null,
): { sampleRate: number; bitDepth: number } | null => {
  if (!song) return null;
  const sampleRate = Number(song.sampleRate ?? 0);
  const bitDepth = Number(song.bitDepth ?? 0);
  if (!Number.isFinite(sampleRate) || !Number.isFinite(bitDepth)) return null;
  if (sampleRate <= 0 || bitDepth <= 0) return null;
  return { sampleRate, bitDepth };
};
