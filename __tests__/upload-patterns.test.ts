import type { TrackMetadata } from '../src/services/local-media/metadata';
import {
  DEFAULT_UPLOAD_PATTERN,
  resolveUploadSubdir,
  sanitizeUploadSubdir,
} from '../src/utils/upload-patterns';

function metadata(overrides: Partial<TrackMetadata> = {}): TrackMetadata {
  return {
    title: 'Song Title',
    artist: 'Artist Name',
    album: 'Album Name',
    albumArtist: 'Artist Name',
    track: 3,
    disc: 1,
    year: 2024,
    genre: 'Electronic',
    duration: 240,
    fileType: 'FLAC',
    bitDepth: 24,
    sampleRate: 96000,
    bitrate: 0,
    ...overrides,
  };
}

describe('resolveUploadSubdir', () => {
  it('uses the default artist/album pattern', () => {
    expect(resolveUploadSubdir(DEFAULT_UPLOAD_PATTERN, metadata())).toBe(
      'Artist Name/Album Name',
    );
  });

  it('falls back to the default when the pattern is empty', () => {
    expect(resolveUploadSubdir('   ', metadata())).toBe(
      'Artist Name/Album Name',
    );
  });

  it('expands optional tokens', () => {
    expect(
      resolveUploadSubdir(
        '{albumartist}/{year}/{disc}/{track} - {title} [{filetype}]',
        metadata(),
      ),
    ).toBe('Artist Name/2024/01/03 - Song Title [FLAC]');
  });

  it('supports token aliases and mixed case', () => {
    expect(resolveUploadSubdir('{Album_Artist}/{GENRE}', metadata())).toBe(
      'Artist Name/Electronic',
    );
  });

  it('sanitizes separators and reserved characters from metadata', () => {
    expect(
      resolveUploadSubdir(
        '{artist}/{album}',
        metadata({
          artist: 'AC/DC',
          album: 'Back in Black: Deluxe?',
        }),
      ),
    ).toBe('AC-DC/Back in Black- Deluxe-');
  });

  it('drops traversal and empty segments', () => {
    expect(resolveUploadSubdir('..//{artist}/./{album}', metadata())).toBe(
      'Artist Name/Album Name',
    );
  });

  it('keeps unknown tokens visible', () => {
    expect(resolveUploadSubdir('{artist}/{unknown}', metadata())).toBe(
      'Artist Name/{unknown}',
    );
  });

  it('falls back when metadata has no usable values', () => {
    expect(resolveUploadSubdir('{genre}', null)).toBe(
      'Unknown Artist/Unknown Album',
    );
  });

  it('falls back to the default pattern when a custom pattern is empty', () => {
    expect(resolveUploadSubdir('{genre}', metadata({ genre: '' }))).toBe(
      'Artist Name/Album Name',
    );
  });
});

describe('sanitizeUploadSubdir', () => {
  it('preserves nested folders', () => {
    expect(sanitizeUploadSubdir('albums/MyAlbum')).toBe('albums/MyAlbum');
  });

  it('removes traversal and empty segments', () => {
    expect(sanitizeUploadSubdir('../albums/./MyAlbum//')).toBe(
      'albums/MyAlbum',
    );
  });

  it('replaces reserved characters', () => {
    expect(sanitizeUploadSubdir('albums/My:Album?')).toBe('albums/My-Album-');
  });
});
