import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useSubsonic } from '../src/contexts/subsonic-context';
import { useNetInfo } from '@react-native-community/netinfo';
import LibraryScreen from '../src/screens/library';
import AlbumsScreen from '../src/screens/library/albums';
import PlaylistsScreen from '../src/screens/library/playlists';
import { useOfflineDownloadStore } from '../src/stores/offline-downloads-store';
import type { DownloadedList, DownloadedSong } from '../src/types/offline-downloads';
import type { SubsonicAlbum, SubsonicPlaylist, SubsonicSong, SubsonicStarred } from '../src/types/subsonic';
import { getOfflineListSongs, mergeOfflineAlbums, mergeOfflinePlaylists } from '../src/utils/offline-library';

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  ActivityIndicator: 'ActivityIndicator',
  FlatList: 'FlatList',
  Image: 'Image',
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  View: 'View',
  StyleSheet: { create: (styles: unknown) => styles },
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
jest.mock('@react-native-community/netinfo', () => ({
  useNetInfo: jest.fn(),
}));
jest.mock('../src/utils/offline-paths', () => ({
  toLocalImageUri: (path: string) => `file://${path}`,
}));
jest.mock('../src/components/text-prompt-modal', () => () => null);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('lucide-react-native', () => ({
  ArrowDownCircle: 'ArrowDownCircle', CheckCircle2: 'CheckCircle2', Cog: 'Cog', Disc3: 'Disc3', Heart: 'Heart', HeartMinus: 'HeartMinus',
  List: 'List', ListMusic: 'ListMusic', ListPlus: 'ListPlus', ListStart: 'ListStart',
  MicVocal: 'MicVocal', Play: 'Play', Plus: 'Plus', Sparkles: 'Sparkles',
  Upload: 'Upload', User2: 'User2', WifiOff: 'WifiOff',
}));
jest.mock('lucide-react-native/icons', () => ({ Radio: 'Radio' }));
jest.mock('../src/components/text', () => ({ __esModule: true, default: 'AppText' }));
jest.mock('../src/components/tailwind-gradient-view', () => ({
  __esModule: true, default: 'Gradient',
}));
jest.mock('../src/components/common-advanced-navigator', () => ({
  __esModule: true,
  default: ({ screens }: { screens: { name: string; component: React.ComponentType }[] }) => {
    const Component = screens.find(screen => screen.name === 'LibraryMain')!.component;
    return <Component />;
  },
}));
jest.mock('../src/contexts/theme-context', () => ({
  useAppTheme: () => ({ theme: { colors: { text: '#fff', background: '#000' } } }),
}));
jest.mock('../src/contexts/subsonic-context', () => ({ useSubsonic: jest.fn() }));
jest.mock('../src/contexts/library-context', () => ({
  useLibrary: () => ({
    starred: mockStarred, loading: false, error: mockLibraryError,
    isStarred: () => false, star: jest.fn(), unstar: jest.fn(), refreshStarred: jest.fn(),
  }),
}));
jest.mock('../src/contexts/playlists-context', () => ({
  usePlaylists: () => ({ playlists: mockPlaylists, loading: false, refreshPlaylists: jest.fn() }),
}));
jest.mock('../src/contexts/favourites-context', () => ({
  useFavourites: () => ({ favourites: [] }),
}));
jest.mock('../src/contexts/curations-context', () => ({
  useCurations: () => ({ collections: [{ id: 'local', name: 'Local curation' }] }),
}));
jest.mock('../src/components/flyout-menu', () => ({
  useFlyout: () => ({ openFlyout: mockOpenFlyout }),
  FlyoutTrigger: 'FlyoutTrigger',
}));
jest.mock('../src/contexts/audio-player-context', () => ({
  useAudioPlayer: () => ({ playSong: mockPlaySong, queueNext: mockQueueNext }),
}));
jest.mock('../src/contexts/carhome-slots-context', () => ({ useCarHomeSlots: () => ({}) }));
jest.mock('../src/utils/subsonic', () => ({
  __esModule: true,
  default: {
    getAlbum: (...args: unknown[]) => mockGetAlbum(...args),
    getPlaylist: (...args: unknown[]) => mockGetPlaylist(...args),
    getCoverArtUrl: () => 'https://server/cover',
  },
}));
jest.mock('../src/utils/storage', () => ({
  STORES: { SETTINGS: 'settings' }, getItem: () => null, setItem: jest.fn(),
}));
jest.mock('../src/components/custom-alert-api', () => ({ Alert: { alert: jest.fn() } }));
jest.mock('../src/screens/library/tracks', () => () => null);

jest.mock('../src/screens/library/artists', () => () => null);

jest.mock('../src/screens/library/stations', () => () => null);
jest.mock('../src/screens/library/curations', () => () => null);
jest.mock('../src/screens/library/create-playlist', () => () => null);
jest.mock('../src/screens/library/create-curation', () => () => null);
jest.mock('../src/screens/library/upload-songs', () => () => null);
jest.mock('../src/screens/library/downloads', () => () => null);

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mockNavigate = jest.fn();
const mockOpenFlyout = jest.fn();
const mockPlaySong = jest.fn();
const mockQueueNext = jest.fn();
const mockGetAlbum = jest.fn();
const mockGetPlaylist = jest.fn();
let mockNetwork = { isConnected: true as boolean | null, isInternetReachable: true as boolean | null };
let mockStarred: SubsonicStarred | null = null;
let mockPlaylists: SubsonicPlaylist[] = [];
let mockLibraryError: string | null = null;
let renderer: ReactTestRenderer;
const SubsonicTestContext = React.createContext<ReturnType<typeof useSubsonic> | null>(null);
const NetworkTestContext = React.createContext<typeof mockNetwork | null>(null);
let subsonicStatus: ReturnType<typeof useSubsonic>;

function provideSubsonic(subsonicEnabled: boolean, loggedIn: boolean) {
  subsonicStatus = {
    subsonicEnabled, loggedIn, isInitialized: true, setSubsonicEnabled: jest.fn(),
  };
}

function harness() {
  return (
    <SubsonicTestContext.Provider value={subsonicStatus}>
      <NetworkTestContext.Provider value={mockNetwork}>
        <LibraryScreen />
      </NetworkTestContext.Provider>
    </SubsonicTestContext.Provider>
  );
}

async function mount() {
  await act(async () => { renderer = create(harness()); });
}

function items(): { id: string; type: string; album?: SubsonicAlbum; playlist?: SubsonicPlaylist }[] {
  return renderer.root.findByType('FlatList' as React.ElementType).props.data;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockNetwork = { isConnected: true, isInternetReachable: true };
  mockStarred = null;
  mockPlaylists = [];
  mockLibraryError = null;
  useOfflineDownloadStore.setState({ lists: {}, songs: {} });
  provideSubsonic(true, true);
  jest.mocked(useSubsonic).mockImplementation(() => React.useContext(SubsonicTestContext)!);
  jest.mocked(useNetInfo).mockImplementation(() => (React.useContext(NetworkTestContext) ?? mockNetwork) as ReturnType<typeof useNetInfo>);
});
afterEach(async () => { await act(async () => renderer.unmount()); });

it.each([[false, false], [false, true], [true, false]])(
  'hides Subsonic controls and opens Create Curation when enabled=%s, loggedIn=%s',
  async (enabled, loggedIn) => {
    provideSubsonic(enabled, loggedIn);
    await mount();

    expect(renderer.root.findAllByType('ScrollView' as React.ElementType)).toHaveLength(0);
    expect(items().some(item => item.type === 'liked-tracks')).toBe(false);
    expect(items().some(item => item.type === 'curation')).toBe(true);
    const plus = renderer.root.findByType('Plus' as React.ElementType);
    await act(async () => plus.parent!.props.onPress());
    expect(mockNavigate).toHaveBeenCalledWith('CreateCuration');
    expect(mockOpenFlyout).not.toHaveBeenCalled();
  },
);

it('shows filters, liked tracks, and the creation menu when Subsonic is available', async () => {
  provideSubsonic(true, true);
  await mount();

  expect(renderer.root.findAllByType('ScrollView' as React.ElementType)).toHaveLength(1);
  expect(items().some(item => item.type === 'liked-tracks')).toBe(true);
  const plus = renderer.root.findByType('Plus' as React.ElementType);
  await act(async () => plus.parent!.props.onPress());
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(mockOpenFlyout).toHaveBeenCalledWith({
    actions: expect.arrayContaining([
      expect.objectContaining({ id: 'create-playlist' }),
      expect.objectContaining({ id: 'create-curation' }),
      expect.objectContaining({ id: 'upload-songs' }),
    ]),
  });
});

it.each([[false, true], [true, false]])(
  'ignores the selected filter after disabling Subsonic or logging out (%s, %s)',
  async (enabled, loggedIn) => {
    provideSubsonic(true, true);
    await mount();
    const filters = renderer.root.findByType('ScrollView' as React.ElementType);
    const artists = filters.findAllByType('Pressable' as React.ElementType)[2];
    await act(async () => artists.props.onPress());
    expect(items()).toHaveLength(0);

    provideSubsonic(enabled, loggedIn);
    await act(async () => renderer.update(harness()));
    expect(renderer.root.findAllByType('ScrollView' as React.ElementType)).toHaveLength(0);
    expect(items().map(item => item.type)).toEqual(['liked-stations', 'curation']);
  },
);

function downloadedSong(id: string, status: DownloadedSong['status'] = 'completed'): DownloadedSong {
  return {
    id, title: `Track ${id}`, artist: 'Stored artist', album: 'Stored album',
    duration: 60, filePath: `/downloads/${id}.mp3`, fileSize: 100,
    status, progress: status === 'completed' ? 1 : 0, referencedBy: [], downloadedAt: 1,
    originalSong: {
      id, title: `Track ${id}`, artist: 'Stored artist', album: 'Stored album',
      duration: 60, year: 2025, albumId: 'album', artistId: 'artist',
      artists: [{ id: 'artist', name: 'Track artist' }],
      albumArtists: [{ id: 'album-artist', name: 'Album artist' }],
    } as SubsonicSong,
  };
}

function downloadedList(id: string, type: DownloadedList['type'], status: DownloadedList['status'] = 'completed'): DownloadedList {
  return {
    id, type, name: `Downloaded ${type}`, artistOrOwner: 'Stored owner',
    coverArtId: 'cover', artworkPath: `/downloads/${id}.jpg`, songIds: ['second', 'first'],
    status, downloadedCount: 2, totalCount: 2, totalBytes: 200, createdAt: 1, updatedAt: 1,
  };
}

function seedDownloads() {
  useOfflineDownloadStore.setState({
    lists: {
      album: downloadedList('album', 'album'),
      playlist: downloadedList('playlist', 'playlist'),
      'liked-songs': downloadedList('liked-songs', 'liked-songs'),
    },
    songs: { first: downloadedSong('first'), second: downloadedSong('second') },
  });
}

async function selectFilter(label: string) {
  const text = renderer.root.findAllByType('AppText' as React.ElementType)
    .find(node => node.props.children === label)!;
  await act(async () => text.parent!.props.onPress());
}

it('shows downloaded-only albums, playlists, and liked songs with empty cold-start server data', async () => {
  seedDownloads();
  await mount();
  expect(items().map(item => item.id)).toEqual(expect.arrayContaining(['album-album', 'playlist-playlist', 'liked-tracks']));
  expect(items().find(item => item.type === 'album')!.album).toMatchObject({
    name: 'Downloaded album', year: 2025, artists: [{ id: 'album-artist', name: 'Album artist' }],
  });
  await selectFilter('Downloaded');
  expect(items().map(item => item.type)).toEqual(['liked-tracks', 'playlist', 'album']);
});

it('keeps downloaded controls and filtering available without a logged-in server', async () => {
  seedDownloads();
  provideSubsonic(true, false);
  await mount();
  await selectFilter('Downloaded');
  expect(items().map(item => item.type)).toEqual(['liked-tracks', 'playlist', 'album']);
  expect(renderer.root.findAllByProps({ accessibilityLabel: 'Downloads' })).toHaveLength(1);
});

it('updates the downloaded filter immediately when a list completes or is removed', async () => {
  const album = downloadedList('album', 'album', 'pending');
  useOfflineDownloadStore.setState({ lists: { album }, songs: { first: downloadedSong('first') } });
  await mount();
  await selectFilter('Downloaded');
  expect(items()).toHaveLength(0);
  await act(async () => useOfflineDownloadStore.setState({ lists: { album: { ...album, status: 'completed' } } }));
  expect(items().map(item => item.id)).toEqual(['album-album']);
  await act(async () => useOfflineDownloadStore.setState({ lists: {} }));
  expect(items()).toHaveLength(0);
});

it('merges by ID without replacing server metadata and reconstructs legacy download metadata', () => {
  seedDownloads();
  const { lists, songs } = useOfflineDownloadStore.getState();
  const album = { id: 'album', name: 'Server album' } as SubsonicAlbum;
  const playlist = { id: 'playlist', name: 'Server playlist' } as SubsonicPlaylist;
  expect(mergeOfflineAlbums([album], lists, songs)).toEqual([album]);
  expect(mergeOfflinePlaylists([playlist], lists, songs)).toEqual([playlist]);
  const legacy = { ...songs.first, originalSong: undefined };
  expect(getOfflineListSongs('album', lists, { first: legacy })).toEqual([
    expect.objectContaining({ id: 'first', title: 'Track first', artists: [], albumArtists: [] }),
  ]);
  expect(mergeOfflineAlbums([], lists, { first: legacy })[0].artists).toEqual([]);
});

it.each([
  ['disconnected', false, true],
  ['internet unreachable', true, false],
] as const)('filters unavailable music when %s and reacts to reconnection', async (_name, isConnected, isInternetReachable) => {
  seedDownloads();
  mockStarred = {
    album: [{ id: 'server-only', name: 'Server only', artists: [] } as unknown as SubsonicAlbum],
    artist: [{ id: 'artist', name: 'Artist', album: [], albumCount: 0 }],
  };
  await mount();
  expect(items().some(item => item.id === 'album-server-only')).toBe(true);
  mockNetwork = { isConnected, isInternetReachable };
  await act(async () => renderer.update(harness()));
  expect(items().some(item => item.id === 'album-server-only' || item.type === 'artist')).toBe(false);
  expect(items().some(item => item.id === 'album-album')).toBe(true);
  mockNetwork = { isConnected: true, isInternetReachable: true };
  await act(async () => renderer.update(harness()));
  expect(items().some(item => item.id === 'album-server-only')).toBe(true);
});

it.each([
  [false, true],
  [true, false],
])('hides filters and liked stations and replaces network errors offline (%s, %s)', async (isConnected, isInternetReachable) => {
  seedDownloads();
  mockLibraryError = 'Network request failed';
  await mount();
  await selectFilter('Artists');
  expect(items()).toHaveLength(0);

  mockNetwork = { isConnected, isInternetReachable };
  await act(async () => renderer.update(harness()));

  expect(renderer.root.findAllByType('ScrollView' as React.ElementType)).toHaveLength(0);
  expect(items().some(item => item.type === 'liked-stations')).toBe(false);
  expect(items().map(item => item.type)).toEqual(expect.arrayContaining(['album', 'playlist', 'liked-tracks']));
  const text = renderer.root.findAllByType('AppText' as React.ElementType).map(node => node.props.children);
  expect(text).toContain('You are offline');
  expect(text).not.toContain('Network request failed');
  expect(renderer.root.findAllByType('WifiOff' as React.ElementType)).toHaveLength(1);
  expect(renderer.root.findAllByProps({ accessibilityLabel: 'Downloads' })).toHaveLength(1);

  mockNetwork = { isConnected: true, isInternetReachable: true };
  await act(async () => renderer.update(harness()));
  expect(renderer.root.findAllByType('ScrollView' as React.ElementType)).toHaveLength(1);
  expect(renderer.root.findAllByType('WifiOff' as React.ElementType)).toHaveLength(0);
  await selectFilter('All');
  expect(items().some(item => item.type === 'liked-stations')).toBe(true);
  expect(renderer.root.findAllByType('AppText' as React.ElementType).map(node => node.props.children)).toContain('Network request failed');
});

it('shows an offline status without requiring a failed library request', async () => {
  mockNetwork = { isConnected: false, isInternetReachable: false };
  await mount();
  expect(renderer.root.findAllByType('AppText' as React.ElementType).map(node => node.props.children)).toContain('You are offline');
  expect(renderer.root.findByType('FlatList' as React.ElementType).props.ListEmptyComponent.props.children).toBe('Your downloaded music will appear here.');
});

it('does not treat unknown NetInfo state as offline', async () => {
  mockNetwork = { isConnected: null, isInternetReachable: null };
  mockStarred = { album: [{ id: 'server-only', artists: [] } as unknown as SubsonicAlbum] };
  await mount();
  expect(items().some(item => item.id === 'album-server-only')).toBe(true);
});

it.each([AlbumsScreen, PlaylistsScreen])('shows offline lists on a cold start in %p and reacts to song changes', async Screen => {
  seedDownloads();
  mockNetwork = { isConnected: true, isInternetReachable: false };
  await act(async () => { renderer = create(<Screen />); });
  expect(items()).toHaveLength(1);
  await act(async () => useOfflineDownloadStore.setState({ songs: {} }));
  expect(items()).toHaveLength(0);
  await act(async () => useOfflineDownloadStore.setState({ songs: { first: downloadedSong('first') } }));
  expect(items()).toHaveLength(1);
});

it.each([
  ['main album', LibraryScreen, 'album'],
  ['main playlist', LibraryScreen, 'playlist'],
  ['albums', AlbumsScreen, 'album'],
  ['playlists', PlaylistsScreen, 'playlist'],
] as const)('%s menu plays and queues only completed downloads offline without server requests', async (_name, Screen, type) => {
  seedDownloads();
  const { lists, songs } = useOfflineDownloadStore.getState();
  const list = { ...lists[type], status: 'paused' as const, songIds: ['second', 'pending', 'first', 'missing'] };
  useOfflineDownloadStore.setState({ lists: { ...lists, [type]: list }, songs: { ...songs, pending: downloadedSong('pending', 'pending') } });
  mockNetwork = { isConnected: true, isInternetReachable: false };
  await act(async () => { renderer = create(Screen === LibraryScreen ? harness() : <Screen />); });
  const flatList = renderer.root.findByType('FlatList' as React.ElementType);
  const item = Screen === LibraryScreen ? items().find(row => row.type === type) : items()[0];
  const row = flatList.props.renderItem({ item, index: 0 });
  await act(async () => {
    if (row.props.onLongPress) row.props.onLongPress();
    else row.props.children.find((child: React.ReactElement) => child.type === 'FlyoutTrigger').props.onPress();
  });
  const menu = mockOpenFlyout.mock.calls[mockOpenFlyout.mock.calls.length - 1][0];
  await act(async () => menu.actions.find((action: { id: string }) => action.id === `play-${type}`).onPress());
  expect(mockPlaySong).toHaveBeenCalledWith([songs.second.originalSong, songs.first.originalSong], 0);
  await act(async () => menu.actions.find((action: { id: string }) => action.id === `queue-${type}`).onPress());
  expect(mockQueueNext.mock.calls.map(call => call[0])).toEqual([songs.first.originalSong, songs.second.originalSong]);
  expect(mockGetAlbum).not.toHaveBeenCalled();
  expect(mockGetPlaylist).not.toHaveBeenCalled();
});

it.each([
  ['main album', LibraryScreen, 'album'],
  ['main playlist', LibraryScreen, 'playlist'],
  ['albums', AlbumsScreen, 'album'],
  ['playlists', PlaylistsScreen, 'playlist'],
] as const)('%s menu still loads server tracks while online', async (_name, Screen, type) => {
  seedDownloads();
  const serverSongs = [downloadedSong('server-track').originalSong!];
  mockGetAlbum.mockResolvedValue({ success: true, data: { song: serverSongs } });
  mockGetPlaylist.mockResolvedValue({ success: true, data: { entry: serverSongs } });
  await act(async () => { renderer = create(Screen === LibraryScreen ? harness() : <Screen />); });
  const flatList = renderer.root.findByType('FlatList' as React.ElementType);
  const item = Screen === LibraryScreen ? items().find(row => row.type === type) : items()[0];
  const row = flatList.props.renderItem({ item, index: 0 });
  await act(async () => {
    if (row.props.onLongPress) row.props.onLongPress();
    else row.props.children.find((child: React.ReactElement) => child.type === 'FlyoutTrigger').props.onPress();
  });
  const menu = mockOpenFlyout.mock.calls[mockOpenFlyout.mock.calls.length - 1][0];
  await act(async () => menu.actions.find((action: { id: string }) => action.id === `play-${type}`).onPress());
  expect(type === 'album' ? mockGetAlbum : mockGetPlaylist).toHaveBeenCalledWith(type);
  expect(mockPlaySong).toHaveBeenCalledWith(serverSongs, 0);
});

it('preserves repeated playlist entries and excludes missing, unfinished, or pathless downloads', () => {
  const lists = { playlist: { ...downloadedList('playlist', 'playlist'), songIds: ['first', 'missing', 'pending', 'pathless', 'first'] } };
  const first = downloadedSong('first');
  expect(getOfflineListSongs('playlist', lists, {
    first, pending: downloadedSong('pending', 'pending'), pathless: { ...downloadedSong('pathless'), filePath: '' },
  })).toEqual([first.originalSong, first.originalSong]);
});

it('refreshes local artwork after download store updates', async () => {
  seedDownloads();
  await mount();
  const before = renderer.root.findByType('FlatList' as React.ElementType).props.renderItem;
  const { lists } = useOfflineDownloadStore.getState();
  await act(async () => useOfflineDownloadStore.setState({
    lists: { ...lists, album: { ...lists.album, artworkPath: '/downloads/new.jpg' } },
  }));
  const flatList = renderer.root.findByType('FlatList' as React.ElementType);
  expect(flatList.props.renderItem).not.toBe(before);
  const row = flatList.props.renderItem({ item: items().find(item => item.type === 'album') });
  const artwork = row.props.children[0];
  expect(artwork.props.children.props.source.uri).toBe('file:///downloads/new.jpg');
});
