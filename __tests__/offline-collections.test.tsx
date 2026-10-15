import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useNetInfo } from '@react-native-community/netinfo';
import AlbumScreen from '../src/screens/album';
import PlaylistScreen from '../src/screens/playlist';
import { useOfflineDownloadStore } from '../src/stores/offline-downloads-store';
import type { DownloadedList, DownloadedSong } from '../src/types/offline-downloads';
import type { SubsonicAlbum, SubsonicPlaylist, SubsonicSong } from '../src/types/subsonic';

jest.mock('react-native', () => {
  const React = require('react');
  return {
    Alert: { alert: jest.fn() },
    FlatList: ({ data, renderItem, ListHeaderComponent, ListEmptyComponent }: {
      data: SubsonicSong[];
      renderItem: (props: { item: SubsonicSong; index: number }) => React.ReactNode;
      ListHeaderComponent: React.ReactNode;
      ListEmptyComponent: React.ReactNode;
    }) => React.createElement(
      'FlatList',
      { data },
      ListHeaderComponent,
      data.length
        ? data.map((item, index) => React.createElement(
          React.Fragment, { key: index }, renderItem({ item, index }),
        ))
        : ListEmptyComponent,
    ),
    Image: 'Image',
    Platform: { OS: 'android' },
    Pressable: 'Pressable',
    StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
    TextInput: 'TextInput',
    View: 'View',
  };
});
jest.mock('@react-native-community/netinfo', () => ({ useNetInfo: jest.fn() }));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('lucide-react-native', () => ({
  ArrowDownUp: 'ArrowDownUp', ArrowUpDown: 'ArrowUpDown', Check: 'Check',
  CheckCircle2: 'CheckCircle2', ChevronLeft: 'ChevronLeft', Download: 'Download',
  EllipsisVertical: 'EllipsisVertical', Heart: 'Heart', HeartMinus: 'HeartMinus',
  List: 'List', ListMusic: 'ListMusic', ListStart: 'ListStart', Play: 'Play',
  Search: 'Search', Shuffle: 'Shuffle', User2: 'User2', X: 'X',
}));
jest.mock('react-native-svg', () => ({
  __esModule: true, default: 'Svg', Defs: 'Defs', LinearGradient: 'LinearGradient',
  Rect: 'Rect', Stop: 'Stop',
}));
jest.mock('../src/components/text', () => ({ __esModule: true, default: 'AppText' }));
jest.mock('../src/components/touchable-scale', () => ({
  __esModule: true, default: 'Pressable',
}));
jest.mock('../src/components/icons/blank', () => ({ __esModule: true, default: 'Blank' }));
jest.mock('../src/components/download-button', () => ({ DownloadButton: 'DownloadButton' }));
jest.mock('../src/components/custom-alert-api', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('../src/components/flyout-menu', () => ({
  FlyoutTrigger: 'FlyoutTrigger', useFlyout: () => ({ openFlyout: jest.fn() }),
}));
jest.mock('../src/contexts/theme-context', () => ({
  useAppTheme: () => ({
    theme: {
      colors: { text: '#fff', background: '#000' },
      shadows: { main: [], glass: [] },
    },
  }),
}));
jest.mock('../src/contexts/audio-player-context', () => ({
  useAudioPlayer: () => ({
    playSong: mockPlaySong, shufflePlay: jest.fn(), queueNext: jest.fn(), currentSongId: null,
  }),
}));
jest.mock('../src/contexts/library-context', () => ({
  useLibrary: () => ({ isStarred: () => false, star: jest.fn(), unstar: jest.fn() }),
}));
jest.mock('../src/contexts/playlists-context', () => ({
  usePlaylists: () => ({
    playlists: [], addSongToPlaylist: jest.fn(), deletePlaylist: jest.fn(),
  }),
}));
jest.mock('../src/contexts/carhome-slots-context', () => ({
  useCarHomeSlots: () => ({ openSaveToSlotMenu: jest.fn() }),
}));
jest.mock('../src/utils/subsonic', () => ({
  __esModule: true,
  default: {
    getAlbum: (...args: unknown[]) => mockGetAlbum(...args),
    getPlaylist: (...args: unknown[]) => mockGetPlaylist(...args),
    getCoverArtUrl: () => 'https://server/cover',
  },
}));
jest.mock('../src/services/download-manager', () => ({
  downloadManager: {
    resolveArtworkUri: jest.fn().mockResolvedValue(null),
    syncList: jest.fn(),
  },
}));
jest.mock('../src/utils/offline-paths', () => ({
  toLocalImageUri: (path: string) => `file://${path}`,
}));
jest.mock('../src/utils/storage', () => ({
  STORES: { OFFLINE_DOWNLOADS: 'offline-downloads' },
  getItem: () => null, setItem: jest.fn(), deleteItem: jest.fn(),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mockPlaySong = jest.fn();
const mockGetAlbum = jest.fn();
const mockGetPlaylist = jest.fn();
type NetworkState = { isConnected: boolean | null; isInternetReachable: boolean | null };
const NetworkTestContext = React.createContext<NetworkState>({
  isConnected: true, isInternetReachable: true,
});
const offlineStates: [string, NetworkState][] = [
  ['disconnected', { isConnected: false, isInternetReachable: null }],
  ['internet unreachable', { isConnected: true, isInternetReachable: false }],
];
let renderer: ReactTestRenderer | undefined;

function song(id: string): SubsonicSong {
  return {
    id, title: `Track ${id}`, artist: 'Stored artist', album: 'Stored album',
    duration: 60, track: 1, artists: [{ id: 'artist', name: 'Stored artist' }],
    albumArtists: [], bitDepth: 16, samplingRate: 44100,
    parent: '', isDir: false, year: 2025, coverArt: '', size: 100,
    contentType: 'audio/mpeg', suffix: 'mp3', bitRate: 128,
    path: `music/${id}.mp3`, discNumber: 1, created: '',
    albumId: 'album', artistId: 'artist', type: 'music', mediaType: 'song',
    bpm: 0, comment: '', sortName: '', musicBrainzId: '', isrc: [], genres: [],
    replayGain: {}, channelCount: 2, moods: [], displayArtist: 'Stored artist',
    displayAlbumArtist: 'Stored artist', contributors: [], displayComposer: '',
    explicitStatus: '',
  };
}

function downloadedSong(id: string, status: DownloadedSong['status'] = 'completed'): DownloadedSong {
  return {
    id, title: `Track ${id}`, artist: 'Stored artist', album: 'Stored album',
    duration: 60, filePath: `/downloads/${id}.mp3`, fileSize: 100,
    status, progress: status === 'completed' ? 1 : 0,
    referencedBy: [], downloadedAt: 1, originalSong: song(id),
  };
}

function seedDownloads(type: 'album' | 'playlist') {
  const songIds = ['second', 'pending', 'missing', 'first', 'pathless', 'downloading', 'error'];
  if (type === 'playlist') songIds.push('second');
  const list: DownloadedList = {
    id: type, type, name: `Downloaded ${type}`, artistOrOwner: 'Stored owner',
    artworkPath: `/downloads/${type}.jpg`, songIds, status: 'downloading',
    downloadedCount: 2, totalCount: songIds.length, totalBytes: 200,
    createdAt: 1, updatedAt: 1,
  };
  useOfflineDownloadStore.setState({
    lists: { [type]: list },
    songs: {
      first: downloadedSong('first'), second: downloadedSong('second'),
      pending: downloadedSong('pending', 'pending'),
      downloading: downloadedSong('downloading', 'downloading'),
      error: downloadedSong('error', 'error'),
      pathless: { ...downloadedSong('pathless'), filePath: '' },
      unrelated: downloadedSong('unrelated'),
    },
  });
  return type === 'playlist' ? [song('second'), song('first'), song('second')] : [song('second'), song('first')];
}

function collection(type: 'album' | 'playlist', tracks: SubsonicSong[]): SubsonicAlbum | SubsonicPlaylist {
  if (type === 'album') {
    return {
      id: type, name: 'Server album', artist: 'Server artist', artists: [],
      duration: 180, song: tracks, artistId: 'artist', coverArt: '',
      songCount: tracks.length, playCount: 0, created: '', year: 2025,
      played: '', userRating: 0, genres: [], musicBrainzId: '',
      isCompilation: false, sortName: '', discTitles: [],
      originalReleaseDate: {}, releaseDate: {}, releaseTypes: [],
      recordLabels: [], moods: [], displayArtist: 'Server artist',
      explicitStatus: '', version: '',
    };
  }
  return {
    id: type, name: 'Server playlist', owner: 'Server owner', duration: 180,
    entry: tracks, public: false, songCount: tracks.length, created: '', changed: '',
  };
}

function harness(type: 'album' | 'playlist', network: NetworkState, tracks: SubsonicSong[]) {
  const data = collection(type, tracks);
  return (
    <NetworkTestContext.Provider value={network}>
      {type === 'album'
        ? <AlbumScreen route={{ params: { album: data as SubsonicAlbum, pageTitle: 'Album' } }} />
        : <PlaylistScreen route={{ params: { playlist: data as SubsonicPlaylist, pageTitle: 'Playlist' } }} />}
    </NetworkTestContext.Provider>
  );
}

function displayedSongs(): SubsonicSong[] {
  return renderer!.root.findByType('FlatList' as React.ElementType).props.data;
}

function displayedTitles() {
  return renderer!.root.findAllByType('AppText' as React.ElementType)
    .map(node => node.props.children)
    .filter(text => typeof text === 'string' && text.startsWith('Track '));
}

async function playAllAndSecondTrack(expectedSongs: SubsonicSong[]) {
  const playIcon = renderer!.root.findByType('Play' as React.ElementType);
  await act(async () => { await playIcon.parent!.props.onPress(); });
  expect(mockPlaySong).toHaveBeenLastCalledWith(expectedSongs, 0);

  const secondTitle = renderer!.root.findAllByType('AppText' as React.ElementType)
    .find(node => node.props.children === expectedSongs[1].title)!;
  await act(async () => { await secondTitle.parent!.parent!.props.onPress(); });
  expect(mockPlaySong).toHaveBeenLastCalledWith(expectedSongs, 1);
  expect(mockPlaySong).toHaveBeenCalledTimes(2);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetAlbum.mockReset();
  mockGetPlaylist.mockReset();
  useOfflineDownloadStore.setState({ lists: {}, songs: {}, currentAccountKey: null });
  jest.mocked(useNetInfo).mockImplementation(() =>
    React.useContext(NetworkTestContext) as ReturnType<typeof useNetInfo>,
  );
});

afterEach(async () => {
  await act(async () => { renderer?.unmount(); });
  renderer = undefined;
  useOfflineDownloadStore.setState({ lists: {}, songs: {} });
});

describe.each(['album', 'playlist'] as const)('%s offline collection', type => {
  it.each(offlineStates)('renders and plays only completed local tracks when %s without loading the server', async (_label, network) => {
    const expectedSongs = seedDownloads(type);
    const serverTracks = [song('server-only'), song('pending'), song('first')];
    await act(async () => { renderer = create(harness(type, network, serverTracks)); });

    expect(displayedSongs()).toEqual(expectedSongs);
    expect(displayedTitles()).toEqual(expectedSongs.map(track => track.title));
    await playAllAndSecondTrack(expectedSongs);
    expect(mockGetAlbum).not.toHaveBeenCalled();
    expect(mockGetPlaylist).not.toHaveBeenCalled();
  });

  it.each(offlineStates)('replaces online server tracks with local tracks on transition to %s', async (_label, network) => {
    const expectedSongs = seedDownloads(type);
    const routeTracks = [song('route-only')];
    const serverTracks = [song('first'), song('server-only'), song('pending'), song('second')];
    const getCollection = type === 'album' ? mockGetAlbum : mockGetPlaylist;
    getCollection.mockResolvedValue({ success: true, data: collection(type, serverTracks) });
    await act(async () => {
      renderer = create(harness(type, { isConnected: true, isInternetReachable: true }, routeTracks));
    });

    expect(getCollection).toHaveBeenCalledTimes(1);
    expect(getCollection).toHaveBeenCalledWith(type);
    expect(displayedSongs()).toEqual(serverTracks);
    expect(displayedTitles()).toEqual(serverTracks.map(track => track.title));

    await act(async () => { renderer!.update(harness(type, network, routeTracks)); });

    expect(displayedSongs()).toEqual(expectedSongs);
    expect(displayedTitles()).toEqual(expectedSongs.map(track => track.title));
    await playAllAndSecondTrack(expectedSongs);
    expect(getCollection).toHaveBeenCalledTimes(1);
    expect(type === 'album' ? mockGetPlaylist : mockGetAlbum).not.toHaveBeenCalled();
  });
});
