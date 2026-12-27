import { useEffect, useMemo, useState, useCallback } from 'react';
import {
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { getOfflineListSongs } from '../utils/offline-library';
import Text from '../components/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SubsonicPlaylist, SubsonicSong } from '../types/subsonic';
import { useNavigation } from '@react-navigation/native';
import {
  ArrowDownUp,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronLeft,
  Download,
  EllipsisVertical,
  Play,
  RefreshCw,
  Search,
  Shuffle,
  X,
} from 'lucide-react-native';
import subsonicService from '../utils/subsonic';
import { useAudioPlayer } from '../contexts/audio-player-context';
import { useAppTheme } from '../contexts/theme-context';
import { FlyoutTrigger, useFlyout } from '../components/flyout-menu';
import { useLibrary } from '../contexts/library-context';
import { usePlaylists } from '../contexts/playlists-context';
import { Alert } from '../components/custom-alert-api';
import Blank from '../components/icons/blank';
import { DownloadButton } from '../components/download-button';
import { useOfflineDownloadStore } from '../stores/offline-downloads-store';
import type {
  DownloadedList,
  DownloadedSong,
} from '../types/offline-downloads';
import { downloadManager } from '../services/download-manager';
import { toLocalImageUri } from '../utils/offline-paths';
import { useLocalMediaStore } from '../stores/local-media-store';
import {
  LOCAL_FILES_PLAYLIST_ID,
  LOCAL_FILES_PLAYLIST_NAME,
  buildLocalFilesPlaylist,
  getLocalTracksArtworkUri,
  isLocalFilesPlaylist,
} from '../utils/local-media';
import TouchableScale from '../components/touchable-scale';
import { formatCount } from '../utils/format';
import {
  AUDIO_QUALITY_COLORS,
  getAudioQualityTier,
} from '../utils/audio-quality';
import Svg, { Defs, Rect, Stop, LinearGradient } from 'react-native-svg';

// Stable empty maps avoid re-rendering the screen on every download progress
// tick while it is browsing online.
const NO_OFFLINE_LISTS: Record<string, DownloadedList> = {};
const NO_OFFLINE_SONGS: Record<string, DownloadedSong> = {};

function formatDuration(duration: number): string {
  const safeDuration = Number.isFinite(duration)
    ? Math.max(0, Math.floor(duration))
    : 0;
  const minutes = Math.floor(safeDuration / 60);
  const seconds = safeDuration % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function PlaylistScreen({
  route,
}: {
  route: { params: { playlist: SubsonicPlaylist; pageTitle: string } };
}) {
  const insets = useSafeAreaInsets();
  const {
    theme: { colors, shadows },
  } = useAppTheme();
  const { openFlyout } = useFlyout();
  const navigation = useNavigation();
  const { playSong, shufflePlay, currentSongId, queueNext } = useAudioPlayer();
  const { playlists, addSongToPlaylist, deletePlaylist } = usePlaylists();
  const { isStarred, star, unstar } = useLibrary();

  const network = useNetInfo();
  const isOffline =
    network.isConnected === false || network.isInternetReachable === false;
  const offlineLists = useOfflineDownloadStore(state =>
    isOffline ? state.lists : NO_OFFLINE_LISTS,
  );
  const offlineSongs = useOfflineDownloadStore(state =>
    isOffline ? state.songs : NO_OFFLINE_SONGS,
  );
  const isLocalPlaylist = isLocalFilesPlaylist(route.params.playlist.id);
  const localTracks = useLocalMediaStore(state => state.tracks);
  const localScanning = useLocalMediaStore(state => state.scanning);
  const localScan = useLocalMediaStore(state => state.scan);
  const localPlaylist = useMemo(
    () => buildLocalFilesPlaylist(localTracks),
    [localTracks],
  );

  const [playlistData, setPlaylistData] = useState<SubsonicPlaylist>(
    route.params.playlist,
  );
  const playlistInfo = isLocalPlaylist ? localPlaylist : playlistData;
  const offlineList = useOfflineDownloadStore(
    state => state.lists[playlistInfo.id],
  );
  const accountKey = useOfflineDownloadStore(state => state.currentAccountKey);

  const [coverUrl, setCoverUrl] = useState<string | null>(() => {
    if (route.params.playlist.id === LOCAL_FILES_PLAYLIST_ID) {
      return getLocalTracksArtworkUri(useLocalMediaStore.getState().tracks);
    }
    const initialList =
      useOfflineDownloadStore.getState().lists[route.params.playlist.id];
    if (initialList?.artworkPath) {
      return toLocalImageUri(initialList.artworkPath);
    }
    const initialCover =
      route.params.playlist.coverArt || route.params.playlist.id;
    return initialCover ? subsonicService.getCoverArtUrl(initialCover) : null;
  });

  useEffect(() => {
    if (!isLocalPlaylist) return;
    setCoverUrl(getLocalTracksArtworkUri(localTracks));
  }, [isLocalPlaylist, localTracks]);

  useEffect(() => {
    if (isLocalPlaylist) return;
    let isMounted = true;

    downloadManager
      .resolveArtworkUri({
        listId: playlistData.id,
        coverArtId: playlistData.coverArt,
      })
      .then(resolved => {
        if (isMounted && resolved) {
          setCoverUrl(resolved);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [
    isLocalPlaylist,
    playlistData.coverArt,
    playlistData.id,
    offlineList?.artworkPath,
    accountKey,
  ]);

  useEffect(() => {
    let mounted = true;
    if (isOffline || isLocalPlaylist) return;

    const loadPlaylist = async () => {
      try {
        const result = await subsonicService.getPlaylist(
          route.params.playlist.id,
        );
        if (mounted && result.success && result.data) {
          const detailedPlaylist = result.data as SubsonicPlaylist;
          if (detailedPlaylist?.entry?.length) {
            setPlaylistData(detailedPlaylist);
            // Dynamic auto-sync if list is downloaded
            if (
              useOfflineDownloadStore
                .getState()
                .isListDownloaded(route.params.playlist.id)
            ) {
              downloadManager.syncList(
                route.params.playlist.id,
                detailedPlaylist.entry,
              );
            }
            return;
          }
        }
      } catch (err) {
        console.warn(
          'Failed to load playlist online, checking offline store:',
          err,
        );
      }

      // Offline fallback
      const offlineList = useOfflineDownloadStore
        .getState()
        .getList(route.params.playlist.id);
      if (mounted && offlineList && offlineList.songIds.length > 0) {
        const storeSongs = useOfflineDownloadStore.getState().songs;
        const offlineSongs = getOfflineListSongs(
          offlineList.id,
          { [offlineList.id]: offlineList },
          storeSongs,
        );
        if (offlineSongs.length > 0) {
          setPlaylistData(prev => ({
            ...prev,
            entry: offlineSongs,
          }));
        }
      }
    };

    loadPlaylist().catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, [route.params.playlist.id, isOffline, isLocalPlaylist]);

  const songs = useMemo(() => {
    if (isLocalPlaylist) return localPlaylist.entry ?? [];
    return isOffline
      ? getOfflineListSongs(
          route.params.playlist.id,
          offlineLists,
          offlineSongs,
        )
      : playlistData.entry ?? [];
  }, [
    isLocalPlaylist,
    localPlaylist.entry,
    isOffline,
    route.params.playlist.id,
    offlineLists,
    offlineSongs,
    playlistData.entry,
  ]);
  const artistNames = playlistInfo.owner;

  const [searchActive, setSearchActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<
    'default' | 'title' | 'artist' | 'album' | 'duration'
  >('default');
  const [sortDesc, setSortDesc] = useState(false);

  const visibleSongs = useMemo(() => {
    let result = songs;

    const query = searchQuery.trim().toLowerCase();
    if (query) {
      result = result.filter(
        song =>
          song.title.toLowerCase().includes(query) ||
          song.artist.toLowerCase().includes(query) ||
          song.album.toLowerCase().includes(query),
      );
    }

    if (sortMode !== 'default') {
      result = [...result].sort((a, b) => {
        let cmp = 0;
        switch (sortMode) {
          case 'title':
            cmp = a.title.localeCompare(b.title);
            break;
          case 'artist':
            cmp = a.artist.localeCompare(b.artist);
            break;
          case 'album':
            cmp = a.album.localeCompare(b.album);
            break;
          case 'duration':
            cmp = a.duration - b.duration;
            break;
        }
        if (cmp === 0) {
          cmp = a.track - b.track;
        }
        return sortDesc ? -cmp : cmp;
      });
    }

    return result;
  }, [songs, searchQuery, sortMode, sortDesc]);

  const openPlaylistMenu = () => {
    if (isLocalPlaylist) {
      openFlyout({
        title: LOCAL_FILES_PLAYLIST_NAME,
        subtitle: `${songs.length} local tracks`,
        actions: [
          { id: 'play-all', label: 'Play all', onPress: playAll, icon: Play },
          {
            id: 'shuffle-play',
            label: 'Shuffle play',
            onPress: playShuffled,
            icon: Shuffle,
          },
          {
            id: 'rescan-local-files',
            label: localScanning ? 'Scanning…' : 'Rescan folders',
            onPress: () => {
              localScan().catch(() => undefined);
            },
            icon: RefreshCw,
            disabled: localScanning,
          },
        ],
      });
      return;
    }

    const isDownloadedCurrently = useOfflineDownloadStore
      .getState()
      .isListDownloaded(playlistData.id);

    openFlyout({
      title: playlistData.name,
      subtitle: `Owner: ${playlistData.owner}`,
      actions: [
        { id: 'play-all', label: 'Play all', onPress: playAll, icon: Play },
        {
          id: 'shuffle-play',
          label: 'Shuffle play',
          onPress: playShuffled,
          icon: Shuffle,
        },
        {
          id: `download-${playlistData.id}`,
          label: isDownloadedCurrently
            ? 'Remove from downloads'
            : 'Download playlist',
          onPress: async () => {
            if (isDownloadedCurrently) {
              downloadManager.removeList(playlistData.id);
            } else {
              downloadManager.downloadList(
                {
                  id: playlistData.id,
                  type: 'playlist',
                  name: playlistData.name,
                  artistOrOwner: playlistData.owner,
                  coverArtId: playlistData.coverArt,
                },
                songs,
              );
            }
          },
          icon: isDownloadedCurrently ? CheckCircle2 : Download,
        },
        {
          id: 'delete-playlist',
          label: 'Delete playlist',
          onPress: deletePlaylistAlert,
          destructive: true,
        },
      ],
    });
  };

  function deletePlaylistAlert() {
    Alert.alert(
      'Delete Playlist',
      `Are you sure you want to delete the playlist "${playlistData.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deletePlaylist(playlistData.id);
              navigation.goBack();
            } catch (error) {
              Alert.alert(
                'Failed to delete playlist',
                error instanceof Error ? error.message : 'Please try again.',
              );
            }
          },
        },
      ],
      { cancelable: true },
    );
  }

  const openSortMenu = () => {
    const options = [
      { id: 'default', label: 'Default', enabled: sortMode === 'default' },
      { id: 'title', label: 'Title', enabled: sortMode === 'title' },
      { id: 'artist', label: 'Artist', enabled: sortMode === 'artist' },
      { id: 'album', label: 'Album', enabled: sortMode === 'album' },
      { id: 'duration', label: 'Duration', enabled: sortMode === 'duration' },
    ];

    openFlyout({
      title: 'Sort tracks',
      actions: [
        ...options.map(option => ({
          id: `sort-${option.id}`,
          label: option.label,
          onPress: () => {
            if (option.id === 'default') {
              setSortMode('default');
              setSortDesc(false);
            } else {
              setSortMode(option.id as Exclude<typeof sortMode, 'default'>);
              setSortDesc(false);
            }
          },
          icon: option.enabled ? Check : Blank,
        })),
        ...(sortMode !== 'default'
          ? [
              {
                id: 'sort-dir',
                label: sortDesc ? 'Ascending' : 'Descending',
                onPress: () => setSortDesc(prev => !prev),
                icon: ArrowDownUp,
              },
            ]
          : []),
      ],
    });
  };

  const playAll = async () => {
    if (!visibleSongs.length) return;
    playSong(visibleSongs, 0);
  };

  const playShuffled = async () => {
    if (!visibleSongs.length) return;
    shufflePlay(visibleSongs);
  };

  const openAddToPlaylistMenu = useCallback(
    (song: SubsonicSong) => {
      openFlyout({
        title: 'Add to playlist',
        subtitle: song.title,
        actions: playlists.length
          ? playlists.map(playlist => ({
              id: `playlist-${playlist.id}`,
              label: playlist.name,
              onPress: async () => {
                try {
                  await addSongToPlaylist(playlist.id, song.id);
                } catch (err) {
                  Alert.alert(
                    'Failed to add song',
                    err instanceof Error ? err.message : 'Please try again.',
                  );
                }
              },
            }))
          : [
              {
                id: 'no-playlists',
                label: 'No playlists available',
                onPress: () => undefined,
                disabled: true,
              },
            ],
      });
    },
    [openFlyout, playlists, addSongToPlaylist],
  );

  const openSongMenu = useCallback(
    (song: SubsonicSong, index: number) => {
      const songIsStarred = isStarred(song.id, 'song');

      const actions: Parameters<typeof openFlyout>[0]['actions'] = [
        {
          id: `play-${song.id}`,
          label: 'Play now',
          onPress: () => playSong(visibleSongs, index),
        },
        {
          id: `next-${song.id}`,
          label: 'Play next',
          onPress: () => queueNext(song),
        },
      ];

      if (!isLocalPlaylist) {
        actions.push(
          {
            id: `fav-${song.id}`,
            label: songIsStarred
              ? 'Remove from favourites'
              : 'Add to favourites',
            onPress: async () => {
              if (songIsStarred) {
                await unstar({ id: song.id });
                return;
              }

              await star({ id: song.id });
            },
          },
          {
            id: `playlist-${song.id}`,
            label: 'Add to playlist',
            onPress: () => openAddToPlaylistMenu(song),
          },
        );
      }

      openFlyout({
        title: song.title,
        subtitle: song.artist,
        actions,
      });
    },
    [
      isLocalPlaylist,
      isStarred,
      openFlyout,
      playSong,
      visibleSongs,
      queueNext,
      star,
      unstar,
      openAddToPlaylistMenu,
    ],
  );

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          backgroundColor: colors.background,
        },
        headerRow: {
          alignItems: 'center',
          flexDirection: 'row',
          marginLeft: 'auto'
        },
        backButton: {
          padding: 8,
          borderRadius: 64,
          backgroundColor: colors.secondLayerThin,
          borderColor: colors.faint,
          borderWidth: 1,
          minWidth: 0,
          zIndex: 1000,
        },
        menuButton: {
          padding: 8,
          borderRadius: 64,
          backgroundColor: colors.secondLayerThin,
          borderColor: colors.faint,
          borderWidth: 1,
          minWidth: 0,
          zIndex: 1000,
        },
        title: {
          fontSize: 32,
          fontWeight: '300',
          color: colors.text,
          flexShrink: 1,
        },
        hero: {
          alignItems: 'center',
          flexShrink: 0
        },
        coverWrap: {
          width: 256,
          height: 256,
          backgroundColor: colors.surface,
          marginBottom: 16,
          marginTop: 20,
        },
        coverImage: {
          width: '100%',
          height: '100%',
          borderWidth: 1,
          borderColor: colors.line,
        },
        albumTitle: {
          color: colors.text,
          fontSize: 20,
          fontWeight: '800',
        },
        artistText: {
          color: colors.textMuted,
          fontSize: 15,
        },
        metaText: {
          color: colors.textMuted,
          fontSize: 13,
          marginTop: 4,
          opacity: 0.8,
        },
        qualityText: {
          color: "#b3b3b3",
          fontSize: 13,
          letterSpacing: 0.5,
          fontWeight: '600',
          marginTop: 4,
          flex: 0,
          alignSelf: 'flex-start',
        },
        qualityTextCD: {
          color: '#7DD3FC',
        },
        qualityTextLossless: {
          color: '#c2af00',
        },
        actionsRow: {
          flexDirection: 'row-reverse',
          alignItems: 'center',
          flexShrink: 0,
          alignSelf: 'flex-start',
          padding: 20,
          position: "relative",
          gap: 8
        },
        actionButton: {
          padding: 12,
          borderRadius: 999,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: 8,
          borderWidth: 1,
          borderColor: "#555555",
          backgroundColor: "transparent"
        },
        playButton: {
          padding: 16,
          backgroundColor: colors.text,
        },
        favouritesButton: {
          padding: 16,
          borderRadius: 999,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: 8,
          aspectRatio: 1,
        },
        playButtonText: {
          color: '#FFFFFF',
          fontSize: 14,
          fontWeight: '700',
        },
        songsHeader: {
          color: colors.textMuted,
          fontSize: 12,
          fontWeight: '600',
          marginBottom: 8,
          marginTop: 6,
          letterSpacing: 0.4,
        },
        trackRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 12,
          borderBottomColor: colors.secondLayerThin,
          borderBottomWidth: 1,
          paddingHorizontal: 16,
        },
        trackIndex: {
          width: 24,
          color: colors.textMuted,
          fontSize: 13,
        },
        trackTextWrap: {
          flex: 1,
          minWidth: 0,
        },
        trackTitle: {
          color: colors.text,
          fontSize: 15,
          fontWeight: '600',
        },
        trackSubtitle: {
          color: colors.textMuted,
          fontSize: 12,
          marginTop: 3,
        },
        activeTrack: {
          color: colors.primary,
        },

        trackDuration: {
          color: colors.textMuted,
          fontSize: 12,
          marginLeft: 8,
        },
        listContent: {
          paddingBottom: insets.bottom + 160,
        },
        artworkBlur: {
          width: '100%',
          height: '100%',
        },
        infoRow: {
          width: "100%",
          minWidth: 0,
          position: "relative"
        },
        infoColumn: {
          flexDirection: "column",
          flex: 1,
          minWidth: 0,
          flexShrink: 0,
          zIndex: 1,
          paddingHorizontal: 20,
        },
        headerButton: {
          padding: 8,
          borderRadius: 64,
          marginLeft: 8,
          backgroundColor: colors.secondLayerThin,
          borderColor: colors.faint,
          borderWidth: 1,
        },
        searchRow: {
          flex: 1,
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
          marginLeft: '8',
          gap: 8,
          backgroundColor: colors.secondLayerThin,
          borderColor: colors.faint,
          borderWidth: 1,
          borderRadius: 64,
          paddingHorizontal: 12,
        },
        searchInput: {
          flex: 1,
          minWidth: 0,
          color: colors.text,
          paddingVertical: 10,
          fontSize: 15,
          padding: 0,
        },
      }),
    [colors.background, colors.card, colors.faint, colors.primary, colors.secondLayerThin, colors.text, colors.textMuted, insets.bottom, insets.top, shadows.glass, shadows.main],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: SubsonicSong; index: number }) => {
      const isActive = currentSongId === item.id;
      const qualityTier = isActive ? getAudioQualityTier(item) : null;
      return (
        <Pressable
          onPress={() => playSong(visibleSongs, index)}
          style={styles.trackRow}
        >
          <Text style={styles.trackIndex}>{index + 1}</Text>
          <View style={styles.trackTextWrap}>
            <Text
              numberOfLines={1}
              style={[
                styles.trackTitle,
                isActive && styles.activeTrack,
                qualityTier && { color: AUDIO_QUALITY_COLORS[qualityTier] },
              ]}
            >
              {item.title}
            </Text>
            <Text numberOfLines={1} style={styles.trackSubtitle}>
              {item.artist}
            </Text>
          </View>
          <Text style={styles.trackDuration}>
            {formatDuration(item.duration)}
          </Text>
          <FlyoutTrigger onPress={() => openSongMenu(item, index)} />
        </Pressable>
      );
    },
    [
      currentSongId,
      styles.trackRow,
      styles.trackIndex,
      styles.trackTextWrap,
      styles.trackTitle,
      styles.activeTrack,
      styles.trackSubtitle,
      styles.trackDuration,
      playSong,
      visibleSongs,
      openSongMenu,
    ],
  );

  return (
    <View style={styles.container}>
      <FlatList
        style={{ flex: 1 }}
        contentContainerStyle={styles.listContent}
        data={visibleSongs}
        keyExtractor={item => item.id}
        ListHeaderComponent={
          <View style={{ position: "relative" }}>
            {coverUrl ? (
              <Image
                source={{ uri: coverUrl }}
                blurRadius={24}
                style={[styles.artworkBlur, StyleSheet.absoluteFill]}
              />
            ) : null}
            <View style={{ paddingHorizontal: 16, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: insets.top }}>
              <Pressable onPress={() => navigation.goBack()} style={styles.backButton}>
                <ChevronLeft size={24} color={colors.text} />
              </Pressable>
              {searchActive ? (
                <View style={styles.searchRow}>
                  <Search size={18} color={colors.textMuted} />
                  <TextInput
                    autoFocus
                    style={styles.searchInput}
                    placeholder="Search tracks..."
                    placeholderTextColor={colors.textMuted}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    returnKeyType="search"
                    clearButtonMode="while-editing"
                  />
                  <Pressable
                    onPress={() => {
                      setSearchActive(false);
                      setSearchQuery('');
                    }}
                    style={[styles.headerButton, { padding: 6 }]}
                    hitSlop={8}
                  >
                    <X size={18} color={colors.textMuted} />
                  </Pressable>
                </View>
              ) : (
                <>
                  <Pressable onPress={openSortMenu} style={[styles.headerButton, { marginLeft: 'auto' }]}>
                    <ArrowUpDown size={20} color={colors.text} />
                  </Pressable>
                  <Pressable
                    onPress={() => setSearchActive(true)}
                    style={styles.headerButton}
                  >
                    <Search size={20} color={colors.text} />
                  </Pressable>
                </>
              )}
            </View>
            <View style={styles.hero}>
              <View style={styles.coverWrap}>
                {coverUrl ? (
                  <Image source={{ uri: coverUrl }} style={styles.coverImage} />
                ) : null}
              </View>

              <View style={styles.infoRow}>
                <Svg
                  height="100%"
                  width="100%"
                  style={{ position: "absolute", bottom: 0, left: 0, right: 0 }}
                >
                  <Defs>
                    <LinearGradient id="grad" x1="0%" y1="0%" x2="0%" y2="100%">
                      <Stop offset="0%" stopColor={colors.background} stopOpacity="0" />
                      <Stop
                        offset="30%"
                        stopColor={colors.background}
                        stopOpacity="0.5"
                      />
                      <Stop
                        offset="700%"
                        stopColor={colors.background}
                        stopOpacity="1"
                      />
                    </LinearGradient>
                  </Defs>
                  <Rect width="100%" height="100%" fill="url(#grad)" />
                </Svg>
                <View style={styles.infoColumn}>
                    <Text numberOfLines={1} style={styles.albumTitle}>
                      {playlistData.name}
                    </Text>
                  <Text numberOfLines={1} style={styles.artistText}>
                    {playlistData.owner}
                  </Text>
                  <Text style={styles.metaText}>
                    {formatCount(songs.length, 'track')} • {formatDuration(playlistData.duration)}
                  </Text>
                </View>
                <View style={styles.actionsRow}>
                  <TouchableScale onPress={openPlaylistMenu} style={styles.actionButton}>
                    <EllipsisVertical size={18} color={colors.text} />
                  </TouchableScale>
                  <DownloadButton
                    listId={playlistData.id}
                    listType="album"
                    listName={playlistData.name}
                    artistOrOwner={artistNames}
                    coverArtId={playlistData.coverArt}
                    songs={songs}
                    style={styles.actionButton}
                    size={18}
                  />
                  <TouchableScale
                    onPress={playShuffled}
                    style={styles.actionButton}
                  >
                    <Shuffle size={18} color={colors.text} />
                  </TouchableScale>
                  <TouchableScale
                    onPress={() => playSong(songs, 0)}
                    style={[styles.actionButton, styles.playButton]}
                  >
                    <Play size={20} color={colors.background} fill={colors.background} strokeWidth={0.1} />
                  </TouchableScale>
                </View>
              </View>
            </View>
          </View>
        }
        renderItem={renderItem}
        ListEmptyComponent={
          <Text style={styles.metaText}>
            {isLocalPlaylist
              ? 'No local tracks yet. Add a music folder in Settings → Local Files.'
              : 'No tracks available for this album.'}
          </Text>
        }
      />
    </View>
  );
}

export default PlaylistScreen;
