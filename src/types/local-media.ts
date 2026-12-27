/**
 * Local media types.
 *
 * Local tracks are stored in SQLite so the library is available instantly on
 * launch; the files themselves stay wherever the user picked them.
 */

export interface LocalMediaFolder {
  /** Tree/document URI returned by the folder picker (content:// on Android). */
  uri: string;
  name: string;
  addedAt: number;
  lastScannedAt: number | null;
}

export interface LocalTrackRow {
  id: string;
  uri: string;
  folderUri: string;
  relativePath: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  track: number;
  disc: number;
  year: number;
  duration: number;
  genre: string;
  /** Container extension, e.g. MP3, FLAC, WAV. */
  fileType: string;
  /** Bits per sample for lossless formats; 0 when unknown or lossy. */
  bitDepth: number;
  /** Sample rate in Hz; 0 when unknown. */
  sampleRate: number;
  /** Average bitrate in kbps; 0 when unknown. */
  bitrate: number;
  /** Ready-to-use URI (content:// or file://) for artwork, if one was found. */
  artworkUri: string | null;
  size: number;
  modifiedAt: number;
  addedAt: number;
  lastSeenAt: number;
}

export interface ScannedAudioFile {
  uri: string;
  relativePath: string;
  name: string;
  size: number;
  modifiedAt: number;
  artworkUri: string | null;
}
