import { SubsonicArtistRef } from "../types/subsonic";

export function formatCount(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function formatArtists(artists: SubsonicArtistRef[]) {
  return artists.map(({ name }) => (name)).join(", ")
}

export function formatTags(tags: string[]) {
  return tags.map(tag => tag.slice(0, 1).toUpperCase() + tag.slice(1)).join(", ")
}

/**
 * Compact quality label for a track.
 * Lossless: "FLAC • 96.0 kHz • 24-bit"
 * Lossy:    "MP3 • 320 kbps"
 */
export function formatAudioQuality(song?: {
  suffix?: string | null;
  bitRate?: number | null;
  samplingRate?: number | null;
  bitDepth?: number | null;
} | null) {
  if (!song) return '';

  const fileType = (song.suffix ?? '').trim().toUpperCase();
  const bitDepth = Number(song.bitDepth ?? 0);
  const sampleRate = Number(song.samplingRate ?? 0);
  const bitRate = Number(song.bitRate ?? 0);
  const parts: string[] = [];

  if (fileType) parts.push(fileType);

  if (bitDepth > 0) {
    if (sampleRate > 0) {
      parts.push(`${(sampleRate / 1000).toFixed(1)} kHz`);
    }
    parts.push(`${Math.round(bitDepth)}-bit`);
  } else if (bitRate > 0) {
    parts.push(`${Math.round(bitRate)} kbps`);
  } else if (sampleRate > 0) {
    parts.push(`${(sampleRate / 1000).toFixed(1)} kHz`);
  }

  return parts.join(' • ');
}
