import { getAudioQualityTier } from '../src/utils/audio-quality';

describe('getAudioQualityTier', () => {
  it('classifies lossless tracks above CD resolution as hi-res', () => {
    expect(
      getAudioQualityTier({
        suffix: 'flac',
        bitDepth: 24,
        samplingRate: 44100,
      }),
    ).toBe('hires-lossless');
    expect(
      getAudioQualityTier({ suffix: 'wav', bitDepth: 16, samplingRate: 48000 }),
    ).toBe('hires-lossless');
  });

  it('classifies 16-bit 44.1 kHz lossless tracks as CD quality', () => {
    expect(
      getAudioQualityTier({
        suffix: 'FLAC',
        bitDepth: 16,
        samplingRate: 44100,
      }),
    ).toBe('cd-quality');
  });

  it('classifies lossy and lower-resolution lossless tracks below CD quality', () => {
    expect(
      getAudioQualityTier({
        suffix: 'opus',
        bitDepth: 16,
        samplingRate: 44100,
      }),
    ).toBe('below-cd');
    expect(
      getAudioQualityTier({
        suffix: 'flac',
        bitDepth: 16,
        samplingRate: 32000,
      }),
    ).toBe('below-cd');
  });

  it('uses MIME metadata and leaves unknown quality unclassified', () => {
    expect(
      getAudioQualityTier({
        contentType: 'audio/flac',
        bitDepth: 24,
        samplingRate: 96000,
      }),
    ).toBe('hires-lossless');
    expect(getAudioQualityTier({ suffix: 'm4a' })).toBeNull();
    expect(getAudioQualityTier(null)).toBeNull();
  });
});
