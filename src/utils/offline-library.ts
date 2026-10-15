import type { DownloadedList, DownloadedSong } from '../types/offline-downloads';
import type { SubsonicAlbum, SubsonicPlaylist, SubsonicSong } from '../types/subsonic';

type Lists = Record<string, DownloadedList>;
type Songs = Record<string, DownloadedSong>;

function toSong(song: DownloadedSong): SubsonicSong {
  if (song.originalSong) return song.originalSong;

  // Older downloads may not have the original server metadata.
  return {
    id: song.id, parent: '', isDir: false, title: song.title,
    album: song.album, artist: song.artist, track: song.trackNumber ?? 0,
    year: 0, coverArt: song.coverArt ?? '', size: song.fileSize,
    contentType: '', suffix: '', duration: song.duration, bitRate: 0,
    path: song.filePath, discNumber: song.discNumber ?? 0, created: '',
    albumId: '', artistId: '', type: 'music', mediaType: 'song', bpm: 0,
    comment: '', sortName: '', musicBrainzId: '', isrc: [], genres: [],
    replayGain: {}, channelCount: 0, samplingRate: song.samplingRate ?? 0,
    bitDepth: song.bitDepth ?? 0, moods: [], artists: [], displayArtist: song.artist,
    albumArtists: [], displayAlbumArtist: song.artist, contributors: [],
    displayComposer: '', explicitStatus: '',
  };
}

/** Completed, playable downloads only; preserves list order (including repeats). */
export function getOfflineListSongs(listId: string, lists: Lists, songs: Songs): SubsonicSong[] {
  return (lists[listId]?.songIds ?? []).flatMap(id => {
    const song = songs[id];
    return song?.status === 'completed' && song.filePath ? [toSong(song)] : [];
  });
}

/** Server metadata wins; downloaded-only albums are reconstructed from stored metadata. */
export function mergeOfflineAlbums(albums: SubsonicAlbum[], lists: Lists, songs: Songs): SubsonicAlbum[] {
  const merged = new Map(albums.map(album => [album.id, album]));
  Object.values(lists).forEach(list => {
    if (list.type !== 'album' || merged.has(list.id)) return;
    const entries = list.songIds.flatMap(id => songs[id] ? [toSong(songs[id])] : []);
    const first = entries[0];
    const artists = first?.albumArtists?.length ? first.albumArtists : first?.artists ?? [];
    const artist = list.artistOrOwner ?? first?.displayAlbumArtist ?? first?.artist ?? '';
    merged.set(list.id, {
      id: list.id, name: list.name, artist, artistId: artists[0]?.id ?? first?.artistId ?? '',
      coverArt: list.coverArtId ?? first?.coverArt ?? '', songCount: list.totalCount,
      duration: entries.reduce((total, song) => total + song.duration, 0),
      playCount: 0, created: new Date(list.createdAt).toISOString(), year: first?.year ?? 0,
      played: '', userRating: 0, genres: first?.genres ?? [], musicBrainzId: '',
      isCompilation: false, sortName: list.name, discTitles: [], originalReleaseDate: {},
      releaseDate: {}, releaseTypes: [], recordLabels: [], moods: [], artists,
      displayArtist: artist, explicitStatus: '', version: '', song: entries,
    });
  });
  return [...merged.values()];
}

/** Server metadata wins; liked songs remain a separate library row. */
export function mergeOfflinePlaylists(playlists: SubsonicPlaylist[], lists: Lists, songs: Songs): SubsonicPlaylist[] {
  const merged = new Map(playlists.map(playlist => [playlist.id, playlist]));
  Object.values(lists).forEach(list => {
    if (list.type !== 'playlist' || merged.has(list.id)) return;
    const entry = list.songIds.flatMap(id => songs[id] ? [toSong(songs[id])] : []);
    merged.set(list.id, {
      id: list.id, name: list.name, owner: list.artistOrOwner ?? '', public: false,
      songCount: list.totalCount, duration: entry.reduce((total, song) => total + song.duration, 0),
      created: new Date(list.createdAt).toISOString(), changed: new Date(list.updatedAt).toISOString(),
      coverArt: list.coverArtId, entry,
    });
  });
  return [...merged.values()];
}
