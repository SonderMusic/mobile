import type { TrackMetadata } from '../services/local-media/metadata';

export const DEFAULT_UPLOAD_PATTERN = '{artist}/{album}';

export const UPLOAD_PATTERN_TOKENS = [
  '{artist}',
  '{album}',
  '{albumartist}',
  '{title}',
  '{track}',
  '{disc}',
  '{year}',
  '{genre}',
  '{filetype}',
] as const;

const TOKEN_RE = /\{([a-z][a-z0-9_-]*)\}/gi;

function tokenValue(key: string, metadata?: TrackMetadata | null): string {
  const normalized = key.toLowerCase().replace(/[_-]/g, '');

  switch (normalized) {
    case 'artist':
      return metadata?.artist?.trim() || 'Unknown Artist';
    case 'album':
      return metadata?.album?.trim() || 'Unknown Album';
    case 'albumartist':
      return (
        metadata?.albumArtist?.trim() ||
        metadata?.artist?.trim() ||
        'Unknown Artist'
      );
    case 'title':
      return metadata?.title?.trim() || '';
    case 'track':
      return metadata?.track ? String(metadata.track).padStart(2, '0') : '';
    case 'disc':
      return metadata?.disc ? String(metadata.disc).padStart(2, '0') : '';
    case 'year':
      return metadata?.year ? String(metadata.year) : '';
    case 'genre':
      return metadata?.genre?.trim() || '';
    case 'filetype':
    case 'ext':
      return metadata?.fileType?.trim() || '';
    default:
      // Keep unknown tokens visible instead of silently dropping them, so a
      // typo is easy to spot in the per-file preview.
      return `{${key}}`;
  }
}

function sanitizeSegment(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/[<>:"\\|?*]/g, '-')
    .replace(/\//g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
    .trim()
    .replace(/[. ]+$/g, '');
}

/**
 * Sanitizes a user-entered folder path while preserving its nested segments.
 * Used for the "one folder" mode so traversal and reserved characters cannot
 * escape the upload root.
 */
export function sanitizeUploadSubdir(subdir: string): string {
  return subdir
    .split(/[\\/]+/)
    .map(sanitizeSegment)
    .filter(Boolean)
    .join('/');
}

/**
 * Expands a folder pattern such as `{artist}/{album}` into a safe relative
 * upload path. Values that contain path separators or filesystem-reserved
 * characters are sanitized so metadata cannot escape the upload root.
 */
export function resolveUploadSubdir(
  pattern: string,
  metadata?: TrackMetadata | null,
): string {
  const source = pattern.trim() || DEFAULT_UPLOAD_PATTERN;
  const resolved = source
    .split(/[\\/]+/)
    .map(segment =>
      sanitizeSegment(
        segment.replace(TOKEN_RE, (_, key: string) =>
          tokenValue(key, metadata),
        ),
      ),
    )
    .filter(Boolean)
    .join('/');

  return resolved || resolveUploadSubdir(DEFAULT_UPLOAD_PATTERN, metadata);
}
