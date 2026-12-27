import {
  resolveDataSaverTranscodingProfile,
  type TranscodingProfile,
} from '../src/types/transcoding';

const profiles: TranscodingProfile[] = [
  { id: 'mp3:128', format: 'mp3', rateKbps: 128, serverDefault: true },
  { id: 'opus:96', format: 'opus', rateKbps: 96, serverDefault: false },
  { id: 'flac16:1411', format: 'flac16', rateKbps: 1411, serverDefault: false },
];

describe('resolveDataSaverTranscodingProfile', () => {
  it('keeps the selected lossy format and bitrate', () => {
    expect(resolveDataSaverTranscodingProfile(profiles, profiles[0])).toEqual({
      id: 'mp3:128',
      format: 'mp3',
      rateKbps: 128,
      serverDefault: true,
    });
  });

  it('uses Opus at 96 kbps when the saved choice is Original or lossless', () => {
    expect(resolveDataSaverTranscodingProfile(profiles, null)).toMatchObject({
      id: 'opus:96',
      format: 'opus',
      rateKbps: 96,
    });
    expect(
      resolveDataSaverTranscodingProfile(profiles, profiles[2]),
    ).toMatchObject({ format: 'opus', rateKbps: 96 });
  });

  it('falls back to a discovered server-default lossy format at 96 kbps', () => {
    expect(
      resolveDataSaverTranscodingProfile([profiles[0], profiles[2]], null),
    ).toMatchObject({ id: 'mp3:96', format: 'mp3', rateKbps: 96 });
  });

  it('returns Original when no lossy format was discovered', () => {
    expect(resolveDataSaverTranscodingProfile([profiles[2]], null)).toBeNull();
  });
});
