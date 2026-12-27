import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { getOfflineListSongs } from '../utils/offline-library';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SubsonicAlbum, SubsonicSong } from '../types/subsonic';
import { useNavigation } from '@react-navigation/native';
import {
  CheckCircle2,
  ChevronLeft,
  Download,
  EllipsisVertical,
  Heart,
  HeartMinus,
  List,
  ListMusic,
  ListStart,
  Play,
  Shuffle,
  User2,
} from 'lucide-react-native';
import subsonicService from '../utils/subsonic';
import { useAudioPlayer } from '../contexts/audio-player-context';
import { useAppTheme } from '../contexts/theme-context';
import { FlyoutTrigger, useFlyout } from '../components/flyout-menu';
import { useLibrary } from '../contexts/library-context';
import { usePlaylists } from '../contexts/playlists-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useCarHomeSlots } from '../contexts/carhome-slots-context';
import Text from '../components/text';
import TouchableScale from '../components/touchable-scale';
import { DownloadButton } from '../components/download-button';
import { useOfflineDownloadStore } from '../stores/offline-downloads-store';
import type {
  DownloadedList,
  DownloadedSong,
} from '../types/offline-downloads';
import { downloadManager } from '../services/download-manager';
import { toLocalImageUri } from '../utils/offline-paths';
import { ActivityIndicator } from 'react-native-paper';
import { formatCount } from '../utils/format';
import {
  AUDIO_QUALITY_COLORS,
  getAudioQualityTier,
} from '../utils/audio-quality';

// Online browsing does not need the download maps. Returning stable empty
// references keeps this screen out of the per-progress re-render storm.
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

function AlbumScreen({
  route,
}: {
  route: { params: { album: SubsonicAlbum; pageTitle: string } };
}) {
  const insets = useSafeAreaInsets();
  const {
    theme: { colors, shadows },
  } = useAppTheme();
  const { openFlyout } = useFlyout();
  const navigation = useNavigation();
  const { playSong, shufflePlay, currentSongId, queueNext } = useAudioPlayer();
  const { playlists, addSongToPlaylist } = usePlaylists();
  const { isStarred, star, unstar } = useLibrary();
  const { openSaveToSlotMenu } = useCarHomeSlots();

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
          marginBottom: 20,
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
          borderColor: colors.line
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
      }),
    [colors.background, colors.card, colors.faint, colors.primary, colors.secondLayerThin, colors.text, colors.textMuted, insets.bottom, insets.top, shadows.glass, shadows.main],
  );

  const network = useNetInfo();
  const isOffline = network.isConnected === false || network.isInternetReachable === false;
  const offlineLists = useOfflineDownloadStore(state =>
    isOffline ? state.lists : NO_OFFLINE_LISTS,
  );
  const offlineSongs = useOfflineDownloadStore(state =>
    isOffline ? state.songs : NO_OFFLINE_SONGS,
  );
  const [loadedAlbum, setAlbumData] = useState<SubsonicAlbum>(route.params.album);
  const albumData = useMemo(() => isOffline
    ? { ...loadedAlbum, song: getOfflineListSongs(route.params.album.id, offlineLists, offlineSongs) }
    : loadedAlbum,
  [isOffline, loadedAlbum, route.params.album.id, offlineLists, offlineSongs]);
  const offlineList = useOfflineDownloadStore(state => state.lists[albumData.id]);
  const accountKey = useOfflineDownloadStore(state => state.currentAccountKey);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const [coverUrl, setCoverUrl] = useState<string | null>(() => {
    const initialList = useOfflineDownloadStore.getState().lists[route.params.album.id];
    if (initialList?.artworkPath) {
      return toLocalImageUri(initialList.artworkPath);
    }
    const initialCover = route.params.album.coverArt || route.params.album.id;
    return initialCover ? subsonicService.getCoverArtUrl(initialCover) : null;
  });

  useEffect(() => {
    let isMounted = true;

    downloadManager.resolveArtworkUri({
      listId: albumData.id,
      coverArtId: albumData.coverArt,
    }).then(resolved => {
      if (isMounted && resolved) {
        setCoverUrl(resolved);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [albumData.coverArt, albumData.id, offlineList?.artworkPath, accountKey]);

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
    [addSongToPlaylist, openFlyout, playlists],
  );

  const openSongMenu = useCallback(
    (song: SubsonicSong, index: number) => {
      const songIsStarred = isStarred(song.id, 'song');
      const songs = albumData.song ?? []

      openFlyout({
        title: song.title,
        subtitle: song.artist,
        coverUrl: coverUrl || undefined,
        actions: [
          {
            id: `play-${song.id}`,
            label: 'Play now',
            onPress: () => playSong(songs, index),
            icon: Play
          },
          {
            id: `next-${song.id}`,
            label: 'Play next',
            onPress: () => queueNext(song),
            icon: ListStart
          },
          {
            id: `artist-${song.id}`,
            label: 'Go to artist',
            onPress: async () => {
              if (song.artists.length === 1) {
                navigation.navigate(
                  ...([
                    'ArtistDetail',
                    {
                      artist: song.artists[0],
                      pageTitle: song.artists[0].name,
                    },
                  ] as never),
                );
              } else if (song.artists.length > 1) {
                openFlyout({
                  title: 'Artist',
                  actions: song.artists.map(artist => ({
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
            icon: User2
          },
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
            icon: songIsStarred ? HeartMinus : Heart
          },
          {
            id: `add-${song.id}`,
            label: 'Add to playlist',
            onPress: () => openAddToPlaylistMenu(song),
            icon: ListMusic,
          },
        ],
      });
    },
    [isStarred, albumData.song, openFlyout, coverUrl, playSong, queueNext, navigation, star, unstar, openAddToPlaylistMenu],
  );


  const albumQualityTier = albumData.song?.[0]
    ? getAudioQualityTier(albumData.song[0])
    : null;
  const isCdQuality = albumQualityTier === 'cd-quality';
  const isLosslessQuality = albumQualityTier === 'hires-lossless';

  const renderItem = useCallback(
    ({ item, index }: { item: SubsonicSong; index: number }) => {
      const isActive = currentSongId === item.id;
      const qualityTier = isActive ? getAudioQualityTier(item) : null;
      const songs = albumData.song ?? []

      return (
        <Pressable
          android_ripple={{ color: colors.secondLayerThin }}
          onPress={() => playSong(songs, index)}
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
              {item.artists.map(artist => artist.name).join(', ')}
            </Text>
          </View>
          <Text style={styles.trackDuration}>
            {formatDuration(item.duration)}
          </Text>
          <FlyoutTrigger onPress={() => openSongMenu(item, index)} />
        </Pressable>
      );
    },
    [albumData.song, colors.secondLayerThin, currentSongId, openSongMenu, playSong, styles.activeTrack, styles.trackDuration, styles.trackIndex, styles.trackRow, styles.trackSubtitle, styles.trackTextWrap, styles.trackTitle],
  );

  useEffect(() => {
    let mounted = true;
    if (isOffline) return;
    setIsLoading(true);

    const loadAlbum = async () => {
      try {
        const result = await subsonicService.getAlbum(route.params.album.id);
        if (mounted && result.success && result.data) {
          const detailedAlbum = result.data as SubsonicAlbum;
          if (detailedAlbum?.song?.length) {
            setAlbumData(detailedAlbum);
            setIsLoading(false);
            return;
          }
        }
      } catch (err) {
        console.warn('Failed to fetch album online, attempting offline fallback:', err);
        setIsLoading(false);
      }

      // Offline fallback
      const offlineList = useOfflineDownloadStore.getState().getList(route.params.album.id);
      if (mounted && offlineList && offlineList.songIds.length > 0) {
        const storeSongs = useOfflineDownloadStore.getState().songs;
        const offlineSongs = getOfflineListSongs(offlineList.id, { [offlineList.id]: offlineList }, storeSongs);
        if (offlineSongs.length > 0) {
          setAlbumData(prev => ({
            ...prev,
            song: offlineSongs,
          }));
          setIsLoading(false);
        }
      }
    };

    loadAlbum().catch(() => undefined);

    return () => {
      mounted = false;
    };
  }, [route.params.album.id, isOffline]);

  const artistNames =
    albumData.artists?.map(artist => artist.name).join(', ') ||
    albumData.artist;

  const playShuffled = async () => {
    if (!albumData.song.length) return;
    shufflePlay(albumData.song);
  };

  const queueAlbumNext = useCallback(async () => {
    const songs = albumData.song ?? [];
    const orderedSongs = [...songs].reverse();
    orderedSongs.forEach(song => queueNext(song));
  }, [albumData.song, queueNext]);

  const openAlbumMenu = useCallback(() => {
    const albumIsStarred = isStarred(albumData.id, 'album');
    const songs = albumData.song ?? [];
    const isDownloadedCurrently = useOfflineDownloadStore.getState().isListDownloaded(albumData.id);

    openFlyout({
      title: albumData.name,
      subtitle: albumData.artist,
      coverUrl: coverUrl || subsonicService.getCoverArtUrl(albumData.coverArt || albumData.id) || undefined,
      actions: [
        {
          id: `play-${albumData.id}`,
          label: 'Play album',
          onPress: async () => {
            try {
              playSong(songs, 0);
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
          id: `artist-${albumData.id}`,
          label: 'Go to artist',
          onPress: async () => {
            if (albumData.artists.length === 1) {
              navigation.navigate(
                ...([
                  'ArtistDetail',
                  {
                    artist: albumData.artists[0],
                    pageTitle: albumData.artists[0].name,
                  },
                ] as never),
              );
            } else if (albumData.artists.length > 1) {
              openFlyout({
                title: 'Artist',
                actions: albumData.artists.map(artist => ({
                  id: `artist-${artist.id}`,
                  label: albumData.name,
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
          id: `queue-${albumData.id}`,
          label: 'Queue album next',
          onPress: async () => {
            try {
              await queueAlbumNext();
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
          id: `favourite-${albumData.id}`,
          label: albumIsStarred
            ? 'Remove from favourites'
            : 'Add to favourites',
          onPress: async () => {
            if (albumIsStarred) {
              await unstar({ albumId: albumData.id });
              return;
            }

            await star({ albumId: albumData.id });
          },
          icon: albumIsStarred ? HeartMinus : Heart,
        },
        {
          id: `slot-${albumData.id}`,
          label: 'Save to speed dial',
          onPress: () =>
            openSaveToSlotMenu({ type: 'album', album: albumData }),
          icon: List,
        },
        {
          id: `download-${albumData.id}`,
          label: isDownloadedCurrently ? 'Remove from downloads' : 'Download album',
          onPress: async () => {
            if (isDownloadedCurrently) {
              downloadManager.removeList(albumData.id);
            } else {
              downloadManager.downloadList(
                {
                  id: albumData.id,
                  type: 'album',
                  name: albumData.name,
                  artistOrOwner: artistNames,
                  coverArtId: albumData.coverArt,
                },
                songs,
              );
            }
          },
          icon: isDownloadedCurrently ? CheckCircle2 : Download,
        },
      ],
    });
  }, [albumData, playSong, isStarred, navigation, openFlyout, openSaveToSlotMenu, queueAlbumNext, star, unstar]);

  const songs = albumData.song ?? [];

  if(isLoading && !albumData.name) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', paddingBottom: insets.bottom + 76 }]}>
        <ActivityIndicator size="large" color={colors.text} />
      </View>
    );
  }

  if (!albumData.name) {
    return null
  }

  return (
    <View style={styles.container}>
      <FlatList
        style={{ flex: 1, zIndex: 1 }}
        contentContainerStyle={styles.listContent}
        data={songs}
        keyExtractor={item => item.id}
        renderItem={renderItem}
        ListHeaderComponent={() => {
          return <View style={{ position: "relative" }}>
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
                      {albumData.name}
                    </Text>
                  <Text numberOfLines={1} style={styles.artistText}>
                    {artistNames}
                  </Text>
                  <Text style={styles.metaText}>
                    {formatCount(songs.length, 'track')} • {formatDuration(albumData.duration)}
                    {(isCdQuality || isLosslessQuality) && "  "}
                    {(isCdQuality || isLosslessQuality) && <Text style={[styles.qualityText, isCdQuality && styles.qualityTextCD, isLosslessQuality && styles.qualityTextLossless]}>
                      {isCdQuality && 'Lossless'}
                      {isLosslessQuality && 'Hi-Res Lossless'}
                    </Text>}
                  </Text>
                </View>
                <View style={styles.actionsRow}>
                  <TouchableScale onPress={openAlbumMenu} style={styles.actionButton}>
                    <EllipsisVertical size={18} color={colors.text} />
                  </TouchableScale>
                  <DownloadButton
                    listId={albumData.id}
                    listType="album"
                    listName={albumData.name}
                    artistOrOwner={artistNames}
                    coverArtId={albumData.coverArt}
                    songs={songs}
                    style={styles.actionButton}
                    size={18}
                  />
                  <TouchableScale
                    onPress={() => {
                      if (isStarred(albumData.id, 'album')) {
                        unstar({ albumId: albumData.id });
                      } else {
                        star({ albumId: albumData.id });
                      }
                    }}
                    style={styles.actionButton}
                  >
                    <Heart
                      size={18}
                      color={
                        isStarred(albumData.id, 'album') ? '#ef4444' : colors.text
                      }
                      fill={
                        isStarred(albumData.id, 'album') ? '#ef4444' : 'transparent'
                      }
                    />
                  </TouchableScale>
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
        }}
        ListEmptyComponent={
          <Text style={styles.metaText}>
            No tracks available for this album.
          </Text>
        }
      />
    </View>
  );
}

export default AlbumScreen;
