/* eslint-disable @typescript-eslint/no-shadow */
/* eslint-disable no-catch-shadow */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import Text from '../components/text';
import {
  CheckCircle2,
  Cog,
  Disc3,
  Download,
  Heart,
  HeartMinus,
  List,
  ListMusic,
  ListPlus,
  ListStart,
  MicVocal,
  Play,
  Plus,
  Sparkles,
  Upload,
  User2,
  WifiOff,
} from 'lucide-react-native';
import { useSubsonic } from '../contexts/subsonic-context';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../contexts/theme-context';
import CommonAdvancedNavigator from '../components/common-advanced-navigator';
import TracksScreen from './library/tracks';
import AlbumsScreen from './library/albums';
import ArtistsScreen from './library/artists';
import PlaylistsScreen from './library/playlists';
import StationsScreen from './library/stations';
import CurationsScreen from './library/curations';
import CreatePlaylistScreen from './library/create-playlist';
import CreateCurationScreen from './library/create-curation';
import UploadSongsScreen from './library/upload-songs';
import DownloadsScreen from './library/downloads';
import { useLibrary } from '../contexts/library-context';
import { usePlaylists } from '../contexts/playlists-context';
import subsonicService from '../utils/subsonic';
import {
  SubsonicAlbum,
  SubsonicArtist,
  SubsonicPlaylist,
  SubsonicSong,
} from '../types/subsonic';
import { useFavourites } from '../contexts/favourites-context';
import { Radio } from 'lucide-react-native/icons';
import { CuratedCollection, useCurations } from '../contexts/curations-context';
import { useFlyout } from '../components/flyout-menu';
import { getItem, setItem, STORES } from '../utils/storage';
import { formatCount } from '../utils/format';
import TailwindGradientView from '../components/tailwind-gradient-view';
import { Alert } from '../components/custom-alert-api';
import { useAudioPlayer } from '../contexts/audio-player-context';
import { useCarHomeSlots } from '../contexts/carhome-slots-context';
import { useOfflineDownloadStore } from '../stores/offline-downloads-store';
import { toLocalImageUri } from '../utils/offline-paths';
import {
  getOfflineListSongs,
  mergeOfflineAlbums,
  mergeOfflinePlaylists,
} from '../utils/offline-library';
import { useNetInfo } from '@react-native-community/netinfo';
import { useLocalMediaStore } from '../stores/local-media-store';
import {
  buildLocalFilesPlaylist,
  getLocalTracksArtworkUri,
  isLocalFilesPlaylist,
  withLocalFilesPlaylist,
} from '../utils/local-media';
import { LibraryStackParamList } from '../types';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getFontFamily } from '../utils/fonts';

const LIBRARY_RECENTS_KEY = 'library-recents-ids';

type LibraryFilter =
  | 'all'
  | 'downloaded'
  | 'artists'
  | 'playlists'
  | 'albums'
  | 'curations';

const LIBRARY_FILTERS: { key: LibraryFilter; label: string }[] = [
  { key: 'all', label: 'all' },
  { key: 'downloaded', label: 'downloaded' },
  { key: 'artists', label: 'artists' },
  { key: 'playlists', label: 'playlists' },
  { key: 'albums', label: 'albums' },
  { key: 'curations', label: 'curations' },
];

type LibraryListItem =
  | { id: 'liked-tracks'; type: 'liked-tracks'; trackCount: number }
  | { id: 'liked-stations'; type: 'liked-stations'; stationCount: number }
  | { id: string; type: 'playlist'; playlist: SubsonicPlaylist }
  | { id: string; type: 'artist'; artist: SubsonicArtist }
  | { id: string; type: 'album'; album: SubsonicAlbum }
  | { id: string; type: 'curation'; curation: CuratedCollection };

function LibraryScreenInternal({
  navigation,
}: NativeStackScreenProps<LibraryStackParamList, 'LibraryMain'>) {
  const {
    theme: { colors },
  } = useAppTheme();
  const { subsonicEnabled, loggedIn } = useSubsonic();
  const subsonicAvailable = subsonicEnabled && loggedIn;
  const { isConnected, isInternetReachable } = useNetInfo();
  const isOffline = isConnected === false || isInternetReachable === false;
  const { starred, loading, error, refreshStarred, isStarred, unstar, star } =
    useLibrary();
  const {
    playlists,
    createPlaylist,
    loading: playlistsLoading,
    refreshPlaylists,
  } = usePlaylists();
  const { favourites } = useFavourites();
  const insets = useSafeAreaInsets();
  const { collections } = useCurations();
  const { openFlyout } = useFlyout();
  const { queueNext, playSong } = useAudioPlayer();
  const { openSaveToSlotMenu } = useCarHomeSlots();

  const [recentIds, setRecentIds] = useState<string[]>([]);
  const offlineLists = useOfflineDownloadStore(state => state.lists);
  const offlineSongs = useOfflineDownloadStore(state => state.songs);
  const hasOfflineLists = Object.keys(offlineLists).length > 0;
  const localEnabled = useLocalMediaStore(state => state.enabled);
  const localTracks = useLocalMediaStore(state => state.tracks);
  const localPlaylist = useMemo(
    () => buildLocalFilesPlaylist(localTracks),
    [localTracks],
  );
  const showFilters =
    !isOffline && (subsonicAvailable || hasOfflineLists || localEnabled);
  const isDownloaded = useCallback(
    (id: string) => offlineLists[id]?.status === 'completed',
    [offlineLists],
  );
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const hasActiveDownloads = useMemo(() => {
    return Object.values(offlineLists).some(
      l => l.status === 'downloading' || l.status === 'pending',
    );
  }, [offlineLists]);

  const getAlbumSongs = useCallback(
    async (albumId: string) => {
      if (isOffline) {
        const songs = getOfflineListSongs(albumId, offlineLists, offlineSongs);
        if (!songs.length)
          throw new Error('No downloaded tracks available in this album');
        return songs;
      }
      const result = await subsonicService.getAlbum(albumId);
      if (!result.success || !result.data) {
        throw new Error(result.error || 'Failed to load album tracks');
      }

      const songs = (result.data as { song?: SubsonicSong[] }).song ?? [];
      if (!songs.length) {
        throw new Error('No tracks available in this album');
      }

      return songs;
    },
    [isOffline, offlineLists, offlineSongs],
  );

  const queueAlbumNext = useCallback(
    async (albumId: string) => {
      const songs = await getAlbumSongs(albumId);
      [...songs].reverse().forEach(song => queueNext(song));
    },
    [getAlbumSongs, queueNext],
  );

  const handlePlayAlbum = useCallback(
    async (albumId: string) => {
      playSong(await getAlbumSongs(albumId), 0);
    },
    [getAlbumSongs, playSong],
  );

  const openAlbumMenu = useCallback(
    (album: SubsonicAlbum) => {
      const albumIsStarred = isStarred(album.id, 'album');

      const offlineList = offlineLists[album.id];
      const menuCover = offlineList?.artworkPath
        ? toLocalImageUri(offlineList.artworkPath)
        : subsonicService.getCoverArtUrl(album.coverArt || album.id) ||
          undefined;

      openFlyout({
        title: album.name,
        subtitle: album.artist,
        coverUrl: menuCover || undefined,
        actions: [
          {
            id: `play-${album.id}`,
            label: 'Play album',
            onPress: async () => {
              try {
                await handlePlayAlbum(album.id);
              } catch (err) {
                Alert.alert(
                  'Unable to play album',
                  err instanceof Error ? err.message : 'Please try again.',
                );
              }
            },
            icon: Play,
          },
          {
            id: `artist-${album.id}`,
            label: 'Go to artist',
            onPress: async () => {
              if (album.artists.length === 1) {
                navigation.navigate(
                  ...([
                    'ArtistDetail',
                    {
                      artist: album.artists[0],
                      pageTitle: album.artists[0].name,
                    },
                  ] as never),
                );
              } else if (album.artists.length > 1) {
                openFlyout({
                  title: 'Artist',
                  actions: album.artists.map(artist => ({
                    id: `artist-${artist.id}`,
                    label: artist.name,
                    onPress: () =>
                      navigation.navigate(
                        ...([
                          'ArtistDetail',
                          { artist, pageTitle: artist.name },
                        ] as never),
                      ),
                  })),
                });
              }
            },
            icon: User2,
          },
          {
            id: `queue-${album.id}`,
            label: 'Queue album next',
            onPress: async () => {
              try {
                await queueAlbumNext(album.id);
              } catch (err) {
                Alert.alert(
                  'Unable to queue album',
                  err instanceof Error ? err.message : 'Please try again.',
                );
              }
            },
            icon: ListStart,
          },
          {
            id: `favourite-${album.id}`,
            label: albumIsStarred
              ? 'Remove from favourites'
              : 'Add to favourites',
            onPress: async () => {
              if (albumIsStarred) {
                await unstar({ albumId: album.id });
                return;
              }

              await star({ albumId: album.id });
            },
            icon: albumIsStarred ? HeartMinus : Heart,
          },
          {
            id: `slot-${album.id}`,
            label: 'Save to speed dial',
            onPress: () => openSaveToSlotMenu({ type: 'album', album }),
            icon: List,
          },
        ],
      });
    },
    [
      handlePlayAlbum,
      isStarred,
      navigation,
      offlineLists,
      openFlyout,
      openSaveToSlotMenu,
      queueAlbumNext,
      star,
      unstar,
    ],
  );

  const openPlaylistMenu = useCallback(
    (playlist: SubsonicPlaylist) => {
      if (isLocalFilesPlaylist(playlist.id)) {
        const localSongs = localPlaylist.entry ?? [];
        openFlyout({
          title: playlist.name,
          subtitle: `${playlist.songCount} local tracks`,
          actions: [
            {
              id: `play-${playlist.id}`,
              label: 'Play playlist',
              icon: Play,
              onPress: () => {
                if (!localSongs.length) {
                  Alert.alert(
                    'Nothing to play',
                    'Add a music folder in Settings → Local Files.',
                  );
                  return;
                }
                playSong(localSongs, 0);
              },
            },
            {
              id: `queue-${playlist.id}`,
              label: 'Queue playlist next',
              icon: ListStart,
              onPress: () => {
                if (!localSongs.length) {
                  Alert.alert(
                    'Nothing to queue',
                    'Add a music folder in Settings → Local Files.',
                  );
                  return;
                }
                [...localSongs].reverse().forEach(song => queueNext(song));
              },
            },
          ],
        });
        return;
      }

      const getSongs = async () => {
        if (isOffline) {
          const songs = getOfflineListSongs(
            playlist.id,
            offlineLists,
            offlineSongs,
          );
          if (!songs.length)
            throw new Error('No downloaded tracks available in this playlist');
          return songs;
        }
        const result = await subsonicService.getPlaylist(playlist.id);
        if (!result.success || !result.data) {
          throw new Error(result.error || 'Failed to load playlist tracks');
        }
        const songs = (result.data as { entry?: SubsonicSong[] }).entry ?? [];
        if (!songs.length)
          throw new Error('No tracks available in this playlist');
        return songs;
      };
      openFlyout({
        title: playlist.name,
        subtitle: `${playlist.songCount} tracks`,
        actions: [
          {
            id: `play-${playlist.id}`,
            label: 'Play playlist',
            icon: Play,
            onPress: async () => {
              try {
                playSong(await getSongs(), 0);
              } catch (error) {
                Alert.alert(
                  'Unable to play playlist',
                  error instanceof Error ? error.message : 'Please try again.',
                );
              }
            },
          },
          {
            id: `queue-${playlist.id}`,
            label: 'Queue playlist next',
            icon: ListStart,
            onPress: async () => {
              try {
                const songs = await getSongs();
                [...songs].reverse().forEach(song => queueNext(song));
              } catch (error) {
                Alert.alert(
                  'Unable to queue playlist',
                  error instanceof Error ? error.message : 'Please try again.',
                );
              }
            },
          },
        ],
      });
    },
    [
      isOffline,
      localPlaylist.entry,
      offlineLists,
      offlineSongs,
      openFlyout,
      playSong,
      queueNext,
    ],
  );

  useEffect(() => {
    const storedRecentIds =
      getItem<string[]>(STORES.SETTINGS, LIBRARY_RECENTS_KEY) ?? [];
    setRecentIds(storedRecentIds);
  }, []);

  const libraryItems = useMemo<LibraryListItem[]>(() => {
    const tracks = starred?.song ?? [];
    const artists = starred?.artist ?? [];
    const albums = mergeOfflineAlbums(
      starred?.album ?? [],
      offlineLists,
      offlineSongs,
    );
    const mergedPlaylists = withLocalFilesPlaylist(
      mergeOfflinePlaylists(playlists, offlineLists, offlineSongs),
      localPlaylist,
      localEnabled,
    );

    const unsorted = [
      subsonicAvailable || offlineLists['liked-songs']
        ? {
            id: 'liked-tracks',
            type: 'liked-tracks',
            trackCount:
              isOffline || !tracks.length
                ? offlineLists['liked-songs']?.totalCount ?? tracks.length
                : tracks.length,
          }
        : null,
      {
        id: 'liked-stations',
        type: 'liked-stations',
        stationCount: favourites.length,
      },
      ...mergedPlaylists.map(playlist => ({
        id: `playlist-${playlist.id}`,
        type: 'playlist' as const,
        playlist,
      })),
      ...artists.map(artist => ({
        id: `artist-${artist.id}`,
        type: 'artist' as const,
        artist,
      })),
      ...albums.map(album => ({
        id: `album-${album.id}`,
        type: 'album' as const,
        album,
      })),
      ...collections.map(curation => ({
        id: `curation-${curation.id}`,
        type: 'curation' as const,
        curation,
      })),
    ].filter(Boolean) as LibraryListItem[];

    const recencyIndex = new Map<string, number>();
    recentIds.forEach((id, index) => {
      recencyIndex.set(id, index);
    });

    return [...unsorted].sort((a, b) => {
      const aIndex = recencyIndex.get(a.id);
      const bIndex = recencyIndex.get(b.id);

      if (aIndex === undefined && bIndex === undefined) return 0;
      if (aIndex === undefined) return 1;
      if (bIndex === undefined) return -1;
      return aIndex - bIndex;
    });
  }, [
    playlists,
    starred,
    subsonicAvailable,
    offlineLists,
    offlineSongs,
    isOffline,
    favourites,
    collections,
    recentIds,
    localPlaylist,
    localEnabled,
  ]);

  const filteredItems = useMemo<LibraryListItem[]>(() => {
    return libraryItems.filter(item => {
      if (isOffline) {
        if (item.type === 'artist' || item.type === 'liked-stations')
          return false;
        // Local files live on the device, so they stay available offline.
        if (
          item.type === 'playlist' &&
          isLocalFilesPlaylist(item.playlist.id)
        ) {
          return true;
        }
        const listId =
          item.type === 'liked-tracks'
            ? 'liked-songs'
            : item.type === 'album'
            ? item.album.id
            : item.type === 'playlist'
            ? item.playlist.id
            : null;
        if (
          listId &&
          !getOfflineListSongs(listId, offlineLists, offlineSongs).length
        )
          return false;
      }
      if (!showFilters) return true;
      switch (filter) {
        case 'downloaded':
          if (item.type === 'liked-tracks') return isDownloaded('liked-songs');
          if (item.type === 'album') return isDownloaded(item.album.id);
          if (item.type === 'playlist') return isDownloaded(item.playlist.id);
          return false;
        case 'artists':
          return item.type === 'artist';
        case 'playlists':
          return item.type === 'playlist' || item.type === 'liked-tracks';
        case 'albums':
          return item.type === 'album';
        case 'curations':
          return item.type === 'curation' || item.type === 'liked-stations';
        default:
          return true;
      }
    });
  }, [
    libraryItems,
    filter,
    showFilters,
    isOffline,
    offlineLists,
    offlineSongs,
    isDownloaded,
  ]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          paddingTop: insets.top + 4,
          backgroundColor: colors.background,
        },
        listContent: {
          paddingBottom: insets.bottom + 260,
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          paddingHorizontal: 16,
          marginBottom: 12,
        },
        title: {
          flex: 1,
          minWidth: 0,
          fontSize: 32,
          color: colors.text,
          fontFamily: getFontFamily(700, 'normal', 'instrumentSans'),
        },
        headerActions: {
          flexDirection: 'row',
          alignItems: 'center',
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 50,
        },
        iconButton: {
          padding: 10,
        },
        row: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingHorizontal: 16,
          paddingVertical: 12,
        },
        artwork: {
          width: 56,
          height: 56,
          overflow: 'hidden',
          backgroundColor: colors.secondLayerThin,
          alignItems: 'center',
          justifyContent: 'center',
        },
        likedArtwork: {
          backgroundColor: colors.text,
        },
        artistArtwork: {
          borderRadius: 64,
        },
        artworkImage: {
          width: '100%',
          height: '100%',
        },
        textWrap: {
          flex: 1,
          minWidth: 0,
        },
        itemTitle: {
          color: colors.text,
          fontSize: 15,
          lineHeight: 20,
          fontWeight: 'semibold',
        },
        subtitle: {
          color: colors.textMuted,
          fontSize: 12,
          lineHeight: 16,
          marginTop: 4,
        },
        helperText: {
          color: colors.textMuted,
          fontSize: 14,
          textAlign: 'center',
          marginTop: 24,
          paddingHorizontal: 24,
        },
        filtersRow: {
          paddingHorizontal: 16,
          marginBottom: 8,
          gap: 8,
        },
        filtersScroll: {
          flexGrow: 0,
          flexShrink: 0,
        },
        filterPill: {
          paddingHorizontal: 16,
          paddingVertical: 6,
          borderRadius: 9999,
          borderWidth: 1,
          borderColor: colors.line,
          alignItems: 'center',
          justifyContent: 'center',
        },
        filterPillActive: {
          backgroundColor: colors.text,
        },
        filterPillText: {
          color: colors.textMuted,
          fontSize: 12,
          fontWeight: '600',
          lineHeight: 24,
        },
        filterPillTextActive: {
          color: colors.secondLayer,
        },
        offlineStatus: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          marginBottom: 12,
          paddingHorizontal: 24,
        },
        offlineText: {
          color: colors.textMuted,
          fontSize: 14,
        },
        errorText: {
          color: colors.notification,
          fontSize: 14,
          textAlign: 'center',
          marginBottom: 12,
          paddingHorizontal: 24,
        },
      }),
    [colors, insets],
  );

  const refreshLibrary = async () => {
    await Promise.all([refreshStarred(), refreshPlaylists()]);
  };

  const renderArtwork = useCallback(
    (item: LibraryListItem) => {
      if (item.type === 'liked-tracks') {
        return (
          <View
            style={[styles.artwork, styles.likedArtwork]}
          >
            <Heart size={24} color={colors.background} fill={colors.background} />
          </View>
        );
      }

      if (item.type === 'liked-stations') {
        return (
          <View
            style={[styles.artwork, { backgroundColor: colors.surface }]}
          >
            <Radio size={24} color={colors.text} />
          </View>
        );
      }

      if (item.type === 'playlist') {
        const isLocal = isLocalFilesPlaylist(item.playlist.id);
        const offlineList = offlineLists[item.playlist.id];
        const coverUri = isLocal
          ? getLocalTracksArtworkUri(localTracks)
          : offlineList?.artworkPath
          ? toLocalImageUri(offlineList.artworkPath)
          : item.playlist.coverArt
          ? subsonicService.getCoverArtUrl(item.playlist.coverArt, 56)
          : subsonicService.getCoverArtUrl(item.playlist.id, 56) || null;

        return (
          <View style={styles.artwork}>
            {coverUri ? (
              <Image source={{ uri: coverUri }} style={styles.artworkImage} />
            ) : (
              <ListMusic size={24} color={colors.textMuted} />
            )}
          </View>
        );
      }

      if (item.type === 'curation') {
        return (
          <TailwindGradientView
            gradientClass={item.curation.color}
            style={styles.artwork}
          >
            <Text style={{ fontSize: 24 }}>{item.curation.icon}</Text>
          </TailwindGradientView>
        );
      }

      if (item.type === 'artist') {
        const coverUri = subsonicService.getCoverArtUrl(item.artist.id, 56);

        return (
          <View style={[styles.artwork, styles.artistArtwork]}>
            {coverUri ? (
              <Image source={{ uri: coverUri }} style={styles.artworkImage} />
            ) : (
              <MicVocal size={24} color={colors.textMuted} />
            )}
          </View>
        );
      }

      const offlineList = offlineLists[item.album.id];
      const coverUri = offlineList?.artworkPath
        ? toLocalImageUri(offlineList.artworkPath)
        : item.album.coverArt
        ? subsonicService.getCoverArtUrl(item.album.coverArt, 56)
        : subsonicService.getCoverArtUrl(item.album.id, 56) || null;

      return (
        <View style={styles.artwork}>
          {coverUri ? (
            <Image source={{ uri: coverUri }} style={styles.artworkImage} />
          ) : (
            <Disc3 size={24} color={colors.textMuted} />
          )}
        </View>
      );
    },
    [
      localTracks,
      offlineLists,
      styles.artwork,
      styles.artworkImage,
      styles.likedArtwork,
      styles.artistArtwork,
      colors.textMuted,
    ],
  );

  const renderText = useCallback(
    (item: LibraryListItem) => {
      if (item.type === 'liked-tracks') {
        const downloaded = isDownloaded('liked-songs');
        return (
          <View style={styles.textWrap}>
            <Text numberOfLines={1} style={styles.itemTitle}>
              Liked Tracks
            </Text>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                marginTop: 4,
              }}
            >
              {downloaded && <CheckCircle2 size={12} color={colors.primary} />}
              <Text
                numberOfLines={1}
                style={[styles.subtitle, { marginTop: 0 }]}
              >
                Playlist • {formatCount(item.trackCount, 'track')}
              </Text>
            </View>
          </View>
        );
      }

      if (item.type === 'liked-stations') {
        return (
          <View style={styles.textWrap}>
            <Text numberOfLines={1} style={styles.itemTitle}>
              Liked Stations
            </Text>
            <Text numberOfLines={1} style={styles.subtitle}>
              Curarion • {formatCount(item.stationCount, 'station')}
            </Text>
          </View>
        );
      }

      if (item.type === 'playlist') {
        const downloaded = isDownloaded(item.playlist.id);
        return (
          <View style={styles.textWrap}>
            <Text numberOfLines={1} style={styles.itemTitle}>
              {item.playlist.name}
            </Text>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                marginTop: 4,
              }}
            >
              {downloaded && <CheckCircle2 size={12} color={colors.primary} />}
              <Text
                numberOfLines={1}
                style={[styles.subtitle, { marginTop: 0 }]}
              >
                Playlist • {item.playlist.owner} •{' '}
                {formatCount(item.playlist.songCount, 'track')}
              </Text>
            </View>
          </View>
        );
      }

      if (item.type === 'curation') {
        return (
          <View style={styles.textWrap}>
            <Text numberOfLines={1} style={styles.itemTitle}>
              {item.curation.name}
            </Text>
            <Text numberOfLines={1} style={styles.subtitle}>
              Curation • {formatCount(item.curation.stations.length, 'station')}
            </Text>
          </View>
        );
      }

      if (item.type === 'artist') {
        return (
          <View style={styles.textWrap}>
            <Text numberOfLines={1} style={styles.itemTitle}>
              {item.artist.name}
            </Text>
            <Text numberOfLines={1} style={styles.subtitle}>
              Artist
            </Text>
          </View>
        );
      }

      const downloaded = isDownloaded(item.album.id);
      return (
        <View style={styles.textWrap}>
          <Text numberOfLines={1} style={styles.itemTitle}>
            {item.album.name}
          </Text>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              marginTop: 4,
            }}
          >
            {downloaded && <CheckCircle2 size={12} color={colors.primary} />}
            <Text numberOfLines={1} style={[styles.subtitle, { marginTop: 0 }]}>
              Album •{' '}
              {item.album.artists.map(artist => artist.name).join(', ') ||
                item.album.artist}
            </Text>
          </View>
        </View>
      );
    },
    [
      styles.itemTitle,
      styles.subtitle,
      styles.textWrap,
      isDownloaded,
      colors.primary,
    ],
  );

  const openItem = useCallback(
    (item: LibraryListItem) => {
      const nextRecentIds = [
        item.id,
        ...recentIds.filter(existingId => existingId !== item.id),
      ];
      setRecentIds(nextRecentIds);
      setItem(STORES.SETTINGS, LIBRARY_RECENTS_KEY, nextRecentIds);

      if (item.type === 'liked-tracks') {
        navigation.navigate('Tracks');
        return;
      }

      if (item.type === 'liked-stations') {
        navigation.navigate('Stations');
        return;
      }

      if (item.type === 'playlist') {
        navigation.navigate('Playlist', {
          playlist: item.playlist,
          pageTitle: item.playlist.name,
        });
        return;
      }

      if (item.type === 'curation') {
        navigation.navigate('Curation', {
          curation: item.curation,
          pageTitle: item.curation.name,
        });
        return;
      }

      if (item.type === 'artist') {
        navigation.navigate('ArtistDetail', {
          artist: item.artist,
          pageTitle: item.artist.name,
        });
        return;
      }

      navigation.navigate('Album', {
        album: item.album,
        pageTitle: item.album.name,
      });
    },
    [navigation, recentIds],
  );

  const renderItem = useCallback(
    ({ item }: any) => (
      <Pressable
        android_ripple={{ color: colors.surface }}
        style={styles.row}
        onPress={() => openItem(item)}
        onLongPress={() => {
          switch (item.type) {
            case 'album':
              openAlbumMenu(item.album);
              break;
            case 'playlist':
              openPlaylistMenu(item.playlist);
              break;
          }
        }}
      >
        {renderArtwork(item)}
        {renderText(item)}
      </Pressable>
    ),
    [
      colors.secondLayerThin,
      openItem,
      openAlbumMenu,
      openPlaylistMenu,
      renderArtwork,
      renderText,
      styles,
    ],
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text numberOfLines={1} style={styles.title}>
          your library
        </Text>
        <View style={styles.headerActions}>
          {(subsonicAvailable || hasOfflineLists) && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Downloads"
              style={styles.iconButton}
              onPress={() => navigation.navigate('Downloads')}
            >
              {hasActiveDownloads ? (
                <ActivityIndicator size={18} color={colors.primary} />
              ) : (
                <Download size={18} color={colors.text} />
              )}
            </Pressable>
          )}
          <Pressable
            style={styles.iconButton}
            onPress={() => {
              if (!subsonicAvailable) {
                navigation.navigate('CreateCuration');
                return;
              }
              openFlyout({
                actions: [
                  {
                    id: 'create-playlist',
                    label: 'Create playlist',
                    onPress: async () => {
                      const newPlaylist = await createPlaylist(
                        `My playlist #${playlists.length + 2}`,
                      );
                      if (newPlaylist) {
                        navigation.navigate('Playlist', {
                          playlist: newPlaylist,
                          pageTitle: newPlaylist.name,
                        });
                      } else {
                        Alert.alert(
                          'Failed to create playlist',
                          'Please try again.',
                        );
                      }
                    },
                    icon: ListPlus,
                  },
                  {
                    id: 'create-curation',
                    label: 'Create curation',
                    onPress: () => navigation.navigate('CreateCuration'),
                    icon: Sparkles,
                  },
                  {
                    id: 'upload-songs',
                    label: 'Upload songs',
                    onPress: () => navigation.navigate('UploadSongs'),
                    icon: Upload,
                  },
                ],
              });
            }}
          >
            <Plus size={18} color={colors.text} />
          </Pressable>
          <Pressable
            style={styles.iconButton}
            onPress={() => navigation.getParent()?.navigate('Settings')}
          >
            <Cog size={18} color={colors.text} />
          </Pressable>
        </View>
      </View>

      {isOffline ? (
        <View style={styles.offlineStatus} accessibilityLiveRegion="polite">
          <WifiOff size={18} color={colors.textMuted} />
          <Text style={styles.offlineText}>You are offline</Text>
        </View>
      ) : error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : null}

      {showFilters ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filtersScroll}
          contentContainerStyle={styles.filtersRow}
        >
          {LIBRARY_FILTERS.map(({ key, label }) => {
            const isActive = filter === key;
            return (
              <Pressable
                key={key}
                style={[styles.filterPill, isActive && styles.filterPillActive]}
                onPress={() => setFilter(key)}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    isActive && styles.filterPillTextActive,
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      <FlatList
        data={filteredItems}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        refreshing={!isOffline && (loading || playlistsLoading)}
        onRefresh={refreshLibrary}
        renderItem={renderItem}
        ListEmptyComponent={
          <Text style={styles.helperText}>
            {isOffline
              ? 'Your downloaded music will appear here.'
              : subsonicAvailable
              ? 'Your liked tracks, playlists, artists, and albums will appear here.'
              : localEnabled
              ? 'Your local tracks will appear here once a scan finishes.'
              : 'Connect an OpenSubsonic server to build your library.'}
          </Text>
        }
      />
    </View>
  );
}

function LibraryScreen() {
  return (
    <CommonAdvancedNavigator
      screens={[
        { name: 'LibraryMain', component: LibraryScreenInternal },
        { name: 'Tracks', component: TracksScreen },
        { name: 'Albums', component: AlbumsScreen },
        { name: 'Artist', component: ArtistsScreen },
        { name: 'Playlists', component: PlaylistsScreen },
        { name: 'CreatePlaylist', component: CreatePlaylistScreen },
        { name: 'Stations', component: StationsScreen },
        { name: 'Curations', component: CurationsScreen },
        { name: 'CreateCuration', component: CreateCurationScreen },
        { name: 'UploadSongs', component: UploadSongsScreen },
        { name: 'Downloads', component: DownloadsScreen },
      ]}
    />
  );
}

export default LibraryScreen;
