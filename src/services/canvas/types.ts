/**
 * Canvas artwork model.
 *
 * Ported from cosmictaserdev-creator/Convx (GPL-3.0), `canvas/CanvasArtwork.kt`.
 * Convx itself is a fork of an open-source (GPL-3.0) Apple Music-style player.
 */

export type CanvasSource = 'auto' | 'apple-music' | 'tidal';

export const CANVAS_SOURCES: CanvasSource[] = ['auto', 'apple-music', 'tidal'];

export interface CanvasArtwork {
  name?: string | null;
  artist?: string | null;
  albumId?: string | null;
  albumName?: string | null;
  static?: string | null;
  /** HLS (.m3u8) or progressive mp4 URL of the looping artwork. */
  animated?: string | null;
  videoUrl?: string | null;
}

export function preferredAnimationUrl(
  artwork: CanvasArtwork | null | undefined,
): string | null {
  const url = artwork?.animated || artwork?.videoUrl;
  return url && url.trim() ? url : null;
}

export function isCanvasSource(value: unknown): value is CanvasSource {
  return (
    typeof value === 'string' && (CANVAS_SOURCES as string[]).includes(value)
  );
}

/**
 * Canvas loops are HLS on Apple Music and mp4 on Tidal. ExoPlayer/AVPlayer
 * detect the container themselves, but keeping this helper makes the fallback
 * order explicit and testable.
 */
export function canvasMimeType(
  url: string,
): 'application/x-mpegURL' | 'video/mp4' {
  const clean = url.split('?')[0].toLowerCase();
  if (clean.endsWith('.mp4')) return 'video/mp4';
  return 'application/x-mpegURL';
}
