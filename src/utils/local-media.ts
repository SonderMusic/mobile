import type { SubsonicPlaylist, SubsonicSong } from '../types/subsonic';
import type { LocalTrackRow } from '../types/local-media';
import { localSongIdForUri } from '../services/local-media/metadata';

export const LOCAL_FILES_PLAYLIST_ID = 'local-files';
export const LOCAL_FILES_PLAYLIST_NAME = 'Local Files';

/** MMKV keys. */
export const LOCAL_MEDIA_ENABLED_KEY = 'local-media-enabled';
export const LOCAL_MEDIA_LAST_SCAN_KEY = 'local-media-last-scan';

/** Rescan while the app is open / foregrounded at most this often. */
export const LOCAL_MEDIA_SCAN_INTERVAL_MS = 15 * 60 * 1000;

export function isLocalSong(song: SubsonicSong | null | undefined): boolean {
  return Boolean(song?.localFileUri) || Boolean(song?.id?.startsWith('local:'));
}

export function isLocalFilesPlaylist(playlistId: string | null | undefined): boolean {
  return playlistId === LOCAL_FILES_PLAYLIST_ID;
}

/** Work with content:// and file:// artwork without mangling either scheme. */
export function getArtworkUri(uri: string | null | undefined): string | null {
  if (!uri) return null;
  if (
    uri.startsWith('file://') ||
    uri.startsWith('content://') ||
    uri.startsWith('http://') ||
    uri.startsWith('https://')
  ) {
    return uri;
  }
  return `file://${uri}`;
}

export function getLocalArtworkUri(song: SubsonicSong | null | undefined): string | null {
  return getArtworkUri(song?.localArtworkUri);
}

/** First embedded/folder cover in the local library, for the playlist hero. */
export function getLocalTracksArtworkUri(
  tracks: LocalTrackRow[],
): string | null {
  for (const track of tracks) {
    const artwork = getArtworkUri(track.artworkUri);
    if (artwork) return artwork;
  }
  return null;
}

function suffixOf(path: string): string {
  const dot = path.lastIndexOf('.');
  return dot >= 0 ? path.slice(dot + 1).toUpperCase() : '';
}

function artistIdFor(name: string): string {
  return `local-artist:${localSongIdForUri(name).slice('local:'.length)}`;
}

function albumIdFor(albumArtist: string, album: string): string {
  return `local-album:${localSongIdForUri(`${albumArtist}\u0000${album}`).slice('local:'.length)}`;
}

/**
 * Present a local track exactly like a server song. The player and every
 * library screen already speak SubsonicSong, so local files get the same
 * queue, artwork, search, sorting and playback treatment.
 */
export function localTrackToSong(track: LocalTrackRow): SubsonicSong {
  const albumId = albumIdFor(track.albumArtist, track.album);
  const artistId = artistIdFor(track.albumArtist || track.artist);
  const fileType = track.fileType || suffixOf(track.uri);

  return {
    id: track.id,
    parent: '',
    isDir: false,
    title: track.title,
    album: track.album,
    artist: track.artist,
    track: track.track,
    year: track.year,
    coverArt: '',
    size: track.size,
    contentType: '',
    suffix: fileType,
    duration: track.duration,
    bitRate: track.bitrate,
    path: track.relativePath,
    discNumber: track.disc,
    created: new Date(track.addedAt).toISOString(),
    albumId,
    artistId,
    type: 'music',
    mediaType: 'song',
    bpm: 0,
    comment: '',
    sortName: track.title.toLowerCase(),
    musicBrainzId: '',
    isrc: [],
    genres: track.genre ? [track.genre] : [],
    replayGain: {},
    channelCount: 0,
    samplingRate: track.sampleRate,
    bitDepth: track.bitDepth,
    moods: [],
    artists: [{ id: artistId, name: track.artist }],
    displayArtist: track.artist,
    albumArtists: [{ id: artistId, name: track.albumArtist }],
    displayAlbumArtist: track.albumArtist,
    contributors: [],
    displayComposer: '',
    explicitStatus: '',
    localFileUri: track.uri,
    localArtworkUri: track.artworkUri ?? undefined,
  };
}

export function localTracksToSongs(tracks: LocalTrackRow[]): SubsonicSong[] {
  return tracks.map(localTrackToSong);
}

export function buildLocalFilesPlaylist(tracks: LocalTrackRow[]): SubsonicPlaylist {
  const entry = localTracksToSongs(tracks);
  const createdAt = tracks.length
    ? new Date(Math.min(...tracks.map(track => track.addedAt))).toISOString()
    : new Date().toISOString();

  return {
    id: LOCAL_FILES_PLAYLIST_ID,
    name: LOCAL_FILES_PLAYLIST_NAME,
    owner: 'This device',
    public: false,
    songCount: entry.length,
    duration: entry.reduce((total, song) => total + song.duration, 0),
    created: createdAt,
    changed: new Date().toISOString(),
    coverArt: undefined,
    entry,
  };
}

/** Adds the synthetic playlist to a server/offline playlist list. */
export function withLocalFilesPlaylist(
  playlists: SubsonicPlaylist[],
  localPlaylist: SubsonicPlaylist,
  enabled: boolean,
): SubsonicPlaylist[] {
  if (!enabled) return playlists;
  return [
    localPlaylist,
    ...playlists.filter(playlist => playlist.id !== LOCAL_FILES_PLAYLIST_ID),
  ];
}

/** Best-effort readable folder name from a picked URI. */
export function deriveFolderName(uri: string): string {
  try {
    const decoded = decodeURIComponent(uri);
    const withoutTrailingSlash = decoded.replace(/\/+$/, '');
    if (uri.startsWith('content://')) {
      const treeIndex = withoutTrailingSlash.lastIndexOf('/tree/');
      const raw = treeIndex >= 0 ? withoutTrailingSlash.slice(treeIndex + 6) : withoutTrailingSlash;
      const afterColon = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw;
      const name = afterColon.split('/').filter(Boolean).pop();
      return name || 'Music folder';
    }
    const name = withoutTrailingSlash.split('/').filter(Boolean).pop();
    return name || 'Music folder';
  } catch {
    return 'Music folder';
  }
}
