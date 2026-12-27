import { NativeModules } from 'react-native';
import {
  BtCodec,
  findCodecByName,
  getCodecType,
  getSongCodecParams,
  normalizeCodecName,
} from '../src/utils/btCodec';

jest.mock('react-native', () => ({
  NativeModules: {
    BtCodecModule: {
      connect: jest.fn(),
      getCurrentCodecInfo: jest.fn(),
      getCodecCapabilities: jest.fn(),
      applyPreferredParams: jest.fn(),
    },
  },
}));

const btCodecModule = NativeModules.BtCodecModule as {
  connect: jest.Mock;
  getCurrentCodecInfo: jest.Mock;
  getCodecCapabilities: jest.Mock;
  applyPreferredParams: jest.Mock;
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('BtCodec bridge', () => {
  it('delegates applyPreferredParams with raw track values and returns the native outcome', async () => {
    const outcome = {
      applied: true,
      verified: true,
      strategy: 'plain',
      codecType: 4,
      sampleRate: 96000,
      bitsPerSample: 24,
    };
    btCodecModule.applyPreferredParams.mockResolvedValue(outcome);

    await expect(BtCodec.applyPreferredParams(96000, 24)).resolves.toEqual(outcome);
    expect(btCodecModule.applyPreferredParams).toHaveBeenCalledWith(96000, 24);
  });

  it('exposes the capability query used for pickers', async () => {
    const capabilities = {
      connected: true,
      supported: true,
      leAudioActive: false,
      currentCodecType: 4,
      selectable: [
        {
          codecType: 4,
          sampleRates: [44100, 48000, 96000],
          bitsPerSample: [16, 24],
          channelModes: [1, 2],
          sampleRateMask: 11,
          bitsPerSampleMask: 3,
          channelModeMask: 3,
        },
      ],
      local: [],
    };
    btCodecModule.getCodecCapabilities.mockResolvedValue(capabilities);

    await expect(BtCodec.getCodecCapabilities()).resolves.toEqual(capabilities);
    expect(btCodecModule.getCodecCapabilities).toHaveBeenCalledTimes(1);
  });

  it('keeps the current codec info shape used by the bit-perfect checks', async () => {
    const info = { codecType: 4, sampleRate: 48000, bitsPerSample: 16 };
    btCodecModule.getCurrentCodecInfo.mockResolvedValue(info);

    await expect(BtCodec.getCurrentCodecInfo()).resolves.toEqual(info);
  });
});

describe('runtime vendor codecs', () => {
  const capabilities = {
    connected: true,
    supported: true,
    leAudioActive: false,
    currentCodecType: 7,
    currentCodecName: 'LHDC V5',
    selectable: [
      {
        codecType: 0,
        codecName: 'SBC',
        sampleRates: [44100, 48000],
        bitsPerSample: [16],
        channelModes: [2],
        sampleRateMask: 3,
        bitsPerSampleMask: 1,
        channelModeMask: 2,
      },
      {
        // The type is whatever this stack assigned — deliberately not 5/6/7/35.
        codecType: 9,
        codecName: 'LHDC V5',
        codecId: 327292174847,
        vendor: true,
        sampleRates: [44100, 48000, 96000],
        bitsPerSample: [16, 24],
        channelModes: [2],
        sampleRateMask: 11,
        bitsPerSampleMask: 3,
        channelModeMask: 2,
      },
      {
        codecType: 5,
        codecName: 'LC3',
        sampleRates: [48000],
        bitsPerSample: [16, 24],
        channelModes: [2],
        sampleRateMask: 2,
        bitsPerSampleMask: 3,
        channelModeMask: 2,
      },
    ],
    local: [],
  };

  it('normalizes vendor name spellings', () => {
    expect(normalizeCodecName('LHDC V5')).toBe('lhdc5');
    expect(normalizeCodecName('lhdcv5')).toBe('lhdc5');
    expect(normalizeCodecName('lhdc-v5')).toBe('lhdc5');
    expect(normalizeCodecName('LC3')).toBe('lc3');
  });

  it('finds LHDC V5 and returns the runtime type, not the hardcoded LC3 value', async () => {
    expect(getCodecType(capabilities, 'LHDC V5')).toBe(9);
    expect(getCodecType(capabilities, 'lhdcv5')).toBe(9);
    expect(findCodecByName(capabilities, 'LHDC V5')?.codecName).toBe('LHDC V5');
    expect(findCodecByName(capabilities, 'LHDC V5')?.codecType).not.toBe(5);

    btCodecModule.getCodecCapabilities.mockResolvedValue(capabilities);
    await expect(BtCodec.getCodecTypeForName('LHDC V5')).resolves.toBe(9);
  });

  it('returns undefined when the stack did not advertise the codec', () => {
    expect(findCodecByName(capabilities, 'L2HC V3')).toBeUndefined();
    expect(getCodecType(null, 'LHDC V5')).toBeUndefined();
  });
});

describe('getSongCodecParams', () => {
  it('passes through real track formats', () => {
    expect(getSongCodecParams({ sampleRate: 96000, bitDepth: 24 })).toEqual({
      sampleRate: 96000,
      bitDepth: 24,
    });
  });

  it('ignores missing, zero and non-finite values', () => {
    expect(getSongCodecParams(null)).toBeNull();
    expect(getSongCodecParams({})).toBeNull();
    expect(getSongCodecParams({ sampleRate: 0, bitDepth: 16 })).toBeNull();
    expect(getSongCodecParams({ sampleRate: 44100, bitDepth: 0 })).toBeNull();
    expect(getSongCodecParams({ sampleRate: Number.NaN, bitDepth: 16 })).toBeNull();
    expect(getSongCodecParams({ sampleRate: -1, bitDepth: 16 })).toBeNull();
  });

  it('coerces nullable server fields', () => {
    expect(getSongCodecParams({ sampleRate: 44100, bitDepth: null })).toBeNull();
    expect(getSongCodecParams({ sampleRate: 44100, bitDepth: undefined })).toBeNull();
  });
});
