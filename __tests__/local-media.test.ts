import type { LocalTrackRow } from '../src/types/local-media';
import {
  LOCAL_FILES_PLAYLIST_ID,
  buildLocalFilesPlaylist,
  deriveFolderName,
  getArtworkUri,
  getLocalArtworkUri,
  getLocalTracksArtworkUri,
  isLocalFilesPlaylist,
  isLocalSong,
  localTrackToSong,
  withLocalFilesPlaylist,
} from '../src/utils/local-media';
import {
  localSongIdForUri,
  readAudioMetadata,
  resolveTrackMetadata,
} from '../src/services/local-media/metadata';
import { readFileBase64 } from '../src/services/local-media/fs';
import { formatAudioQuality } from '../src/utils/format';
import { getSongCodecParams } from '../src/utils/btCodec';

jest.mock('../src/services/local-media/fs', () => ({
  readFileBase64: jest.fn(),
}));

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeBase64(bytes: Uint8Array): string {
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const hasSecond = i + 1 < bytes.length;
    const hasThird = i + 2 < bytes.length;
    const first = bytes[i];
    const second = hasSecond ? bytes[i + 1] : 0;
    const third = hasThird ? bytes[i + 2] : 0;
    output += BASE64_ALPHABET[first >> 2];
    output += BASE64_ALPHABET[((first & 0x03) << 4) | (second >> 4)];
    output += hasSecond
      ? BASE64_ALPHABET[((second & 0x0f) << 2) | (third >> 6)]
      : '=';
    output += hasThird ? BASE64_ALPHABET[third & 0x3f] : '=';
  }
  return output;
}

function serveBuffer(buffer: Uint8Array) {
  jest.mocked(readFileBase64).mockImplementation(async (_uri, offset, length) =>
    encodeBase64(buffer.subarray(offset, offset + length)),
  );
}

function writeAscii(target: Uint8Array, offset: number, value: string) {
  for (let i = 0; i < value.length; i++) {
    target[offset + i] = value.charCodeAt(i);
  }
}

function writeU16LE(target: Uint8Array, offset: number, value: number) {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >> 8) & 0xff;
}

function writeU32LE(target: Uint8Array, offset: number, value: number) {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >> 8) & 0xff;
  target[offset + 2] = (value >> 16) & 0xff;
  target[offset + 3] = (value >>> 24) & 0xff;
}

function writeU32BE(target: Uint8Array, offset: number, value: number) {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >> 16) & 0xff;
  target[offset + 2] = (value >> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

const track: LocalTrackRow = {
  id: localSongIdForUri('content://music/one.mp3'),
  uri: 'content://music/one.mp3',
  folderUri: 'content://music',
  relativePath: 'Album/one.mp3',
  title: 'One',
  artist: 'Artist',
  album: 'Album',
  albumArtist: 'Album Artist',
  track: 1,
  disc: 1,
  year: 2020,
  duration: 185,
  genre: 'Rock',
  fileType: 'FLAC',
  bitDepth: 24,
  sampleRate: 96000,
  bitrate: 2304,
  artworkUri: 'content://music/cover.jpg',
  size: 1024,
  modifiedAt: 1,
  addedAt: 1_600_000_000_000,
  lastSeenAt: 1_600_000_000_000,
};

describe('local media helpers', () => {
  it('identifies local songs by URI or ID prefix', () => {
    expect(isLocalSong(localTrackToSong(track))).toBe(true);
    expect(isLocalSong({ ...localTrackToSong(track), localFileUri: undefined, id: 'local:123' })).toBe(true);
    expect(isLocalSong({ ...localTrackToSong(track), localFileUri: undefined, id: 'server:123' })).toBe(false);
    expect(isLocalSong(null)).toBe(false);
  });

  it('keeps content, file and remote artwork schemes intact', () => {
    expect(getArtworkUri('content://music/cover.jpg')).toBe('content://music/cover.jpg');
    expect(getArtworkUri('file:///tmp/cover.jpg')).toBe('file:///tmp/cover.jpg');
    expect(getArtworkUri('https://example.com/cover.jpg')).toBe('https://example.com/cover.jpg');
    expect(getArtworkUri('/tmp/cover.jpg')).toBe('file:///tmp/cover.jpg');
    expect(getArtworkUri(null)).toBeNull();
    expect(getLocalArtworkUri(localTrackToSong(track))).toBe('content://music/cover.jpg');
    expect(getLocalArtworkUri(null)).toBeNull();
    expect(
      getLocalTracksArtworkUri([
        { ...track, artworkUri: null },
        track,
      ]),
    ).toBe('content://music/cover.jpg');
    expect(getLocalTracksArtworkUri([])).toBeNull();
  });

  it('maps a track onto a playable pseudo-Subsonic song', () => {
    const song = localTrackToSong(track);

    expect(song.id).toBe(track.id);
    expect(song.localFileUri).toBe(track.uri);
    expect(song.localArtworkUri).toBe(track.artworkUri);
    expect(song.title).toBe('One');
    expect(song.suffix).toBe('FLAC');
    expect(song.bitDepth).toBe(24);
    expect(song.samplingRate).toBe(96000);
    expect(song.bitRate).toBe(2304);
    expect(song.artists).toHaveLength(1);
    expect(song.albumArtists[0].name).toBe('Album Artist');
    expect(
      getSongCodecParams({
        sampleRate: song.samplingRate,
        bitDepth: song.bitDepth,
      }),
    ).toEqual({ sampleRate: 96000, bitDepth: 24 });
    expect(getSongCodecParams({ sampleRate: 44100, bitDepth: 0 })).toBeNull();
  });

  it('builds the Local Files pseudo playlist', () => {
    const playlist = buildLocalFilesPlaylist([track, { ...track, id: 'local:two', uri: 'content://music/two.mp3', duration: 15 }]);

    expect(playlist.id).toBe(LOCAL_FILES_PLAYLIST_ID);
    expect(playlist.name).toBe('Local Files');
    expect(playlist.owner).toBe('This device');
    expect(playlist.songCount).toBe(2);
    expect(playlist.duration).toBe(200);
    expect(playlist.entry?.[0].localFileUri).toBe(track.uri);
  });

  it('builds an empty Local Files playlist without tracks', () => {
    const playlist = buildLocalFilesPlaylist([]);

    expect(playlist.songCount).toBe(0);
    expect(playlist.duration).toBe(0);
    expect(playlist.entry).toEqual([]);
  });

  it('adds the local playlist only when enabled, without duplicates', () => {
    const local = buildLocalFilesPlaylist([track]);
    const serverPlaylist = {
      ...local,
      id: 'server-playlist',
      name: 'Server playlist',
      owner: 'me',
    };

    expect(withLocalFilesPlaylist([serverPlaylist], local, false)).toEqual([serverPlaylist]);
    expect(withLocalFilesPlaylist([serverPlaylist], local, true).map(p => p.id)).toEqual([
      LOCAL_FILES_PLAYLIST_ID,
      'server-playlist',
    ]);

    const stale = { ...local, name: 'Stale local files' };
    expect(withLocalFilesPlaylist([stale, serverPlaylist], local, true).map(p => p.name)).toEqual([
      'Local Files',
      'Server playlist',
    ]);
  });

  it('checks the pseudo playlist ID', () => {
    expect(isLocalFilesPlaylist(LOCAL_FILES_PLAYLIST_ID)).toBe(true);
    expect(isLocalFilesPlaylist('other')).toBe(false);
    expect(isLocalFilesPlaylist(undefined)).toBe(false);
  });

  it('derives a readable folder name from picked URIs', () => {
    expect(deriveFolderName('content://com.android.externalstorage.documents/tree/primary%3AMusic')).toBe('Music');
    expect(deriveFolderName('content://com.android.externalstorage.documents/tree/primary%3AMusic%2FAlbums')).toBe('Albums');
    expect(deriveFolderName('file:///storage/emulated/0/Music')).toBe('Music');
    expect(deriveFolderName('')).toBe('Music folder');
  });
});

describe('local metadata', () => {
  it('creates deterministic IDs from URIs', () => {
    expect(localSongIdForUri('content://a')).toBe(localSongIdForUri('content://a'));
    expect(localSongIdForUri('content://a')).not.toBe(localSongIdForUri('content://b'));
    expect(localSongIdForUri('content://a').startsWith('local:')).toBe(true);
  });

  it('falls back to filenames when tags are missing', () => {
    const metadata = resolveTrackMetadata({}, 'Artist - Song_Name.mp3', 'Folder');

    expect(metadata.title).toBe('Song Name');
    expect(metadata.artist).toBe('Artist');
    expect(metadata.album).toBe('Folder');
    expect(metadata.albumArtist).toBe('Artist');
    expect(metadata.duration).toBe(0);
    expect(metadata.fileType).toBe('MP3');
    expect(metadata.bitDepth).toBe(0);
    expect(metadata.sampleRate).toBe(0);
    expect(metadata.bitrate).toBe(0);
  });

  it('labels lossless and lossy quality differently', () => {
    expect(
      formatAudioQuality({
        suffix: 'FLAC',
        bitDepth: 24,
        samplingRate: 96000,
        bitRate: 2304,
      }),
    ).toBe('FLAC • 96.0 kHz • 24-bit');
    expect(
      formatAudioQuality({ suffix: 'MP3', bitRate: 320, samplingRate: 44100 }),
    ).toBe('MP3 • 320 kbps');
    expect(formatAudioQuality(null)).toBe('');
  });

  it('prefers embedded tags over filename fallbacks', () => {
    const metadata = resolveTrackMetadata(
      {
        title: 'Tagged title',
        artist: 'Tagged artist',
        album: 'Tagged album',
        albumArtist: 'Tagged album artist',
        track: 4,
        disc: 2,
        year: 1999,
        genre: 'Jazz',
        duration: 123.6,
        bitDepth: 24,
        sampleRate: 96000,
        bitrate: 2304,
      },
      'untagged.flac',
      'Folder',
    );

    expect(metadata.title).toBe('Tagged title');
    expect(metadata.albumArtist).toBe('Tagged album artist');
    expect(metadata.track).toBe(4);
    expect(metadata.disc).toBe(2);
    expect(metadata.year).toBe(1999);
    expect(metadata.duration).toBe(124);
    expect(metadata.fileType).toBe('FLAC');
    expect(metadata.bitDepth).toBe(24);
    expect(metadata.sampleRate).toBe(96000);
    expect(metadata.bitrate).toBe(2304);
  });
});

describe('local audio format probing', () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  it('reads bit depth, sample rate and bitrate from a WAV header', async () => {
    const sampleRate = 96000;
    const channels = 2;
    const bitDepth = 24;
    const byteRate = (sampleRate * channels * bitDepth) / 8;
    const dataSize = byteRate / 100;
    const buffer = new Uint8Array(44 + dataSize);

    writeAscii(buffer, 0, 'RIFF');
    writeU32LE(buffer, 4, 36 + dataSize);
    writeAscii(buffer, 8, 'WAVE');
    writeAscii(buffer, 12, 'fmt ');
    writeU32LE(buffer, 16, 16);
    writeU16LE(buffer, 20, 1);
    writeU16LE(buffer, 22, channels);
    writeU32LE(buffer, 24, sampleRate);
    writeU32LE(buffer, 28, byteRate);
    writeU16LE(buffer, 32, (channels * bitDepth) / 8);
    writeU16LE(buffer, 34, bitDepth);
    writeAscii(buffer, 36, 'data');
    writeU32LE(buffer, 40, dataSize);

    serveBuffer(buffer);
    const metadata = await readAudioMetadata(
      'content://music/hi-res.wav',
      buffer.length,
      'hi-res.wav',
    );

    expect(metadata.sampleRate).toBe(96000);
    expect(metadata.bitDepth).toBe(24);
    expect(metadata.bitrate).toBe(4608);
    expect(metadata.duration).toBe(0.01);
  });

  it('reads bit depth and sample rate from a FLAC streaminfo block', async () => {
    const sampleRate = 96000;
    const bitDepth = 24;
    const totalSamples = sampleRate * 2;
    const streamInfo = new Uint8Array(34);

    streamInfo[10] = (sampleRate >> 12) & 0xff;
    streamInfo[11] = (sampleRate >> 4) & 0xff;
    streamInfo[12] =
      ((sampleRate & 0x0f) << 4) |
      (1 << 1) | // stereo
      (((bitDepth - 1) >> 4) & 0x01);
    streamInfo[13] =
      (((bitDepth - 1) & 0x0f) << 4) |
      ((totalSamples / 0x100000000) & 0x0f);
    writeU32BE(streamInfo, 14, totalSamples >>> 0);

    const buffer = concatBytes([
      Uint8Array.from([0x66, 0x4c, 0x61, 0x43]), // fLaC
      Uint8Array.from([0x80, 0x00, 0x00, 0x22]),
      streamInfo,
      new Uint8Array(250_000),
    ]);

    serveBuffer(buffer);
    const metadata = await readAudioMetadata(
      'content://music/hi-res.flac',
      buffer.length,
      'hi-res.flac',
    );

    expect(metadata.sampleRate).toBe(96000);
    expect(metadata.bitDepth).toBe(24);
    expect(metadata.duration).toBe(2);
    expect(metadata.bitrate).toBe(1000);
  });

  it('reads sample rate and average bitrate from an MP3 frame', async () => {
    const frameLength = Math.floor((144 * 320_000) / 44100);
    const buffer = new Uint8Array(frameLength);

    // MPEG-1 Layer III, 320 kbps, 44.1 kHz, stereo, no CRC.
    buffer[0] = 0xff;
    buffer[1] = 0xfb;
    buffer[2] = 0xe0;
    buffer[3] = 0x00;

    serveBuffer(buffer);
    const metadata = await readAudioMetadata(
      'content://music/lossy.mp3',
      buffer.length,
      'lossy.mp3',
    );

    expect(metadata.sampleRate).toBe(44100);
    expect(metadata.bitrate).toBe(320);
    expect(metadata.bitDepth).toBeUndefined();
  });
});
