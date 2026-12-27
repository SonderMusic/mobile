import { useRemote, RemoteTrack, sendRemote } from '../stores/sonder-remote';
import {
  usePlaybackTarget,
  useRemoteArtwork,
} from '../hooks/usePlaybackTarget';
import { useOfflineDownloadStore } from '../stores/offline-downloads-store';
import { toLocalImageUri } from '../utils/offline-paths';
import { getLocalArtworkUri, isLocalSong } from '../utils/local-media';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  GestureResponderEvent,
  Image,
  Platform,
  Pressable,
  ScrollView,
  ScrollViewInstance,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Bluetooth,
  Cast,
  ChevronDown,
  Disc3,
  EllipsisVertical,
  Heart,
  HeartMinus,
  History,
  List,
  ListMusic,
  MicVocal,
  Monitor,
  Minus,
  Plus,
  Volume2,
  VolumeX,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  User2,
} from 'lucide-react-native';
import { useAudioPlayer } from '../contexts/audio-player-context';
import subsonicService from '../utils/subsonic';
import { useLibrary } from '../contexts/library-context';
import {
  GestureDetector,
  useNativeGesture,
  usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  interpolate,
  Extrapolation,
  Easing,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useAppTheme } from '../contexts/theme-context';
import { useFavourites } from '../contexts/favourites-context';
import {
  AlbumArtResult,
  fetchTrackDataCached,
  LyricsResult,
  TrackInfo,
} from '../utils/lyrics';
import { SubsonicSong } from '../types/subsonic';
import { usePlaylists } from '../contexts/playlists-context';
import { useFlyout } from '../components/flyout-menu';
import { Station } from 'radio-browser-api';
import { useCurations } from '../contexts/curations-context';
import { useCarHomeSlots } from '../contexts/carhome-slots-context';
import { BtCodec } from '../utils/btCodec';
import { SystemUi } from '../utils/systemUi';
import { useBluetoothOutput } from '../hooks/useBluetoothOutput';
import { formatArtists, formatAudioQuality } from '../utils/format';
import Text from '../components/text';
import TouchableScale from '../components/touchable-scale';
import Smartphone from 'lucide-react-native/icons/smartphone';
import {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';
import { RootStackParamList } from '../types';
import { AnyGesture } from 'react-native-gesture-handler/lib/typescript/v3/types';
import BlurredArtworkBackground from '../components/blurred-artwork-background';
import CanvasArtworkView from '../components/canvas-artwork';
import { useCanvasArtwork } from '../hooks/useCanvasArtwork';
import { useAnimatedFavicon } from '../hooks/useAnimatedFavicon';
import { useCanvasPreferences } from '../stores/canvas-store';
import { preferredAnimationUrl } from '../services/canvas/types';
import LinearGradient from 'react-native-linear-gradient';

const DISMISS_THRESHOLD = 200;
const VELOCITY_THRESHOLD = 500;

function useDelayedMount(isActive: boolean, duration = 200) {
  const [shouldMount, setShouldMount] = useState(isActive);
  const [isVisible, setIsVisible] = useState(isActive);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (isActive) {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      setShouldMount(true);
      // defer visible to next tick so transition triggers
      const id = requestAnimationFrame(() => setIsVisible(true));
      return () => cancelAnimationFrame(id);
    }
    setIsVisible(false);
    timeoutRef.current = setTimeout(() => setShouldMount(false), duration);
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [isActive, duration]);

  return { shouldMount, isVisible };
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }

  const totalSeconds = Math.floor(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = totalSeconds % 60;

  return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
}

type QueueEntry = SubsonicSong | (RemoteTrack & { playing: boolean });

function QueueItem({
  item,
  index,
  position = 'after',
  active = false,
  navigation,
}: {
  item: QueueEntry;
  index: number;
  position?: 'before' | 'after';
  active: boolean;
  navigation: NativeStackNavigationProp<
    RootStackParamList,
    'NowPlaying',
    undefined
  >;
}) {
  const {
    theme: { colors },
  } = useAppTheme();
  const [coverError, setCoverError] = useState(false);
  const { isStarred, star, unstar } = useLibrary();
  const { playlists, addSongToPlaylist } = usePlaylists();
  const { openFlyout } = useFlyout();
  const { openSaveToSlotMenu } = useCarHomeSlots();
  const { playFromQueue } = useAudioPlayer();

  const openAddToPlaylistMenu = (song: SubsonicSong) => {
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
  };

  const openSongMenu = (song: SubsonicSong) => {
    const songIsStarred = isStarred(song.id, 'song');

    // Server-side album/artist/favourite actions do not exist for files that
    // live on the device. Show their origin instead of failing requests.
    if (isLocalSong(song)) {
      openFlyout({
        title: song.title,
        subtitle: `${song.artist} • ${song.album}`,
        coverUrl: getLocalArtworkUri(song) || undefined,
        actions: [
          {
            id: `local-${song.id}`,
            label: 'Stored on this device',
            disabled: true,
            onPress: () => undefined,
          },
        ],
      });
      return;
    }

    openFlyout({
      title: song.title,
      subtitle: `${song.artist} • ${song.album}`,
      coverUrl:
        getLocalArtworkUri(song) ||
        subsonicService.getCoverArtUrl(song.coverArt) ||
        undefined,
      actions: [
        {
          id: `album-${song.id}`,
          label: 'Go to album',
          icon: Disc3,
          onPress: async () => {
            try {
              const res = await subsonicService.getAlbum(song.albumId);
              if (res.success && res.data) {
                navigation.navigate(
                  ...([
                    'Main',
                    {
                      screen: 'Home',
                      params: {
                        screen: 'Album',
                        params: {
                          album: res.data as any,
                          pageTitle: song.album,
                        },
                      },
                    },
                    false,
                    true,
                  ] as never),
                );
              }
            } catch (err) {
              Alert.alert(
                'Failed to load album',
                err instanceof Error ? err.message : 'Please try again.',
              );
            }
          },
        },
        {
          id: `artist-${song.id}`,
          label: 'Go to artist',
          icon: User2,
          onPress: async () => {
            if (song.artists.length === 1) {
              navigation.navigate(
                ...([
                  'Main',
                  {
                    screen: 'Home',
                    params: {
                      screen: 'ArtistDetail',
                      params: {
                        artist: song.artists[0],
                        pageTitle: song.artists[0].name,
                      },
                    },
                  },
                  false,
                  true,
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
                        'Main',
                        {
                          screen: 'Home',
                          params: {
                            screen: 'ArtistDetail',
                            params: {
                              artist,
                              pageTitle: artist.name,
                            },
                          },
                        },
                        false,
                        true,
                      ] as never),
                    ),
                })),
              });
            }
          },
        },
        {
          id: `fav-${song.id}`,
          icon: songIsStarred ? HeartMinus : Heart,
          label: songIsStarred ? 'Remove from favourites' : 'Add to favourites',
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
          icon: ListMusic,
          label: 'Add to playlist',
          onPress: () => openAddToPlaylistMenu(song),
        },
        {
          id: `slot-${song.albumId}`,
          label: 'Save album to speed dial',
          icon: List,
          onPress: async () => {
            try {
              const res = await subsonicService.getAlbum(song.albumId);
              if (res.success && res.data) {
                openSaveToSlotMenu({ type: 'album', album: res.data as any });
              }
            } catch (err) {
              Alert.alert(
                'Failed to load album',
                err instanceof Error ? err.message : 'Please try again.',
              );
            }
          },
        },
      ],
    });
  };

  const styles = useMemo(
    () =>
      StyleSheet.create({
        row: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          borderBottomWidth: 1,
          borderColor: colors.secondLayerThin,
          padding: 8,
          opacity: position === 'before' ? 0.6 : 1,
          backgroundColor: active ? colors.secondLayerThin : 'transparent',
        },
        coverWrap: {
          width: 52,
          height: 52,
          overflow: 'hidden',
          backgroundColor: colors.secondLayerThin,
          alignItems: 'center',
          justifyContent: 'center',
        },
        coverImage: {
          width: '100%',
          height: '100%',
        },
        coverFallback: {
          color: '#b3b3b3',
          fontSize: 14,
        },
        textWrap: {
          flex: 1,
          minWidth: 0,
        },
        trackTitle: {
          color: '#FFFFFF',
          fontSize: 15,
          fontWeight: 'semibold',
        },
        subtitle: {
          color: '#FFFFFF',
          fontSize: 13,
          opacity: 0.72,
        },
      }),
    [colors.primary, colors.secondLayerThin, position, active],
  );
  const remote = useRemote(s => s.session);
  const desktopTrack = 'playing' in item ? item : null;
  const song = 'playing' in item ? null : item;
  const art = useRemoteArtwork(desktopTrack);
  const offlineSong = useOfflineDownloadStore(
    state => song && state.songs[song.id],
  );
  const coverUri = song
    ? getLocalArtworkUri(song) ||
      (offlineSong?.status === 'completed' && offlineSong.artworkPath
        ? toLocalImageUri(offlineSong.artworkPath)
        : song.coverArt
        ? subsonicService.getCoverArtUrl(song.coverArt, 64)
        : null)
    : art?.imageUrl;
  return (
    <TouchableScale
      disabled={
        !!remote && (remote.desktop.guest || remote.state.casting || active)
      }
      onLongPress={song ? () => openSongMenu(song) : undefined}
      onPress={() =>
        song ? playFromQueue(song.id) : sendRemote('queue=' + index)
      }
      style={styles.row}
      scale={0.98}
    >
      <View style={styles.coverWrap}>
        {coverUri && !coverError ? (
          <Image
            src={coverUri}
            onError={e => {
              setCoverError(true);
              console.warn(e.nativeEvent.error);
            }}
            style={styles.coverImage}
          />
        ) : (
          <Disc3 color={'#FFFFFF'} size={16} />
        )}
      </View>
      <View style={styles.textWrap}>
        <Text numberOfLines={1} style={styles.trackTitle}>
          {song ? song.title : desktopTrack?.name}
        </Text>
        <Text numberOfLines={1} style={styles.subtitle}>
          {song ? formatArtists(song.artists) : desktopTrack?.artist}
        </Text>
      </View>
      <Text numberOfLines={1} style={styles.subtitle}>
        {song ? formatTime(song.duration) : ''}
      </Text>
    </TouchableScale>
  );
}

function HistoryItem({
  active = false,
  station,
  item,
}: {
  active: boolean;
  station?: Station;
  item:
    | { type: 'history'; track: RemoteTrack }
    | {
        type: 'song';
        track: TrackInfo;
        albumArt: AlbumArtResult;
      }
    | {
        type: 'intermission';
      };
}) {
  const {
    theme: { colors },
  } = useAppTheme();
  const [coverError, setCoverError] = useState(false);
  const styles = useMemo(
    () =>
      StyleSheet.create({
        row: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          marginHorizontal: 8,
          borderWidth: 1,
          borderColor: active ? colors.secondLayerThin : 'transparent',
          padding: 8,
          borderRadius: 16,
          backgroundColor: active ? colors.secondLayerThin : 'transparent',
        },
        coverWrap: {
          width: 52,
          height: 52,
          borderRadius: 12,
          overflow: 'hidden',
          backgroundColor: colors.secondLayerThin,
          alignItems: 'center',
          justifyContent: 'center',
        },
        coverImage: {
          width: '100%',
          height: '100%',
        },
        coverFallback: {
          color: '#b3b3b3',
          fontSize: 14,
        },
        textWrap: {
          flex: 1,
          minWidth: 0,
        },
        trackTitle: {
          color: '#FFFFFF',
          fontSize: 15,
          fontWeight: 'semibold',
        },
        subtitle: {
          color: '#FFFFFF',
          fontSize: 13,
          opacity: 0.72,
        },
      }),
    [colors.primary, colors.secondLayerThin],
  );
  const art = useRemoteArtwork(item.type === 'history' ? item.track : null);
  const coverUri =
    item.type === 'history'
      ? art?.imageUrl
      : item.type === 'song'
      ? item.albumArt.imageUrl
      : station?.favicon || null;
  return (
    <Pressable style={styles.row}>
      <View style={styles.coverWrap}>
        {coverUri && !coverError ? (
          <Image
            source={{ uri: coverUri }}
            style={styles.coverImage}
            onError={() => setCoverError(true)}
          />
        ) : (
          <Text style={styles.coverFallback}>♪</Text>
        )}
      </View>
      <View style={styles.textWrap}>
        <Text numberOfLines={1} style={styles.trackTitle}>
          {item.type === 'history'
            ? item.track.name
            : item.type === 'song'
            ? item.track.title
            : 'Intermission'}
        </Text>
        {item.type !== 'intermission' && (
          <Text numberOfLines={1} style={styles.subtitle}>
            {item.track.artist}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

function QueueScreen({
  coverUrl,
  queueScrollGesture,
  navigation,
}: {
  coverUrl: string | null;
  queueScrollGesture: AnyGesture;
  navigation: NativeStackNavigationProp<
    RootStackParamList,
    'NowPlaying',
    undefined
  >;
}) {
  const styles = useMemo(
    () =>
      StyleSheet.create({
        backgroundOverlaySecondary: {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.12)',
        },
      }),
    [],
  );
  const local = useAudioPlayer();
  const remote = useRemote(s => s.session);
  const queue = remote ? remote.state.queue : local.queue;
  const currentIndex = remote
    ? remote.state.queue.findIndex(row => row.playing)
    : local.queue.findIndex(row => row.id === local.currentSong?.id);
  type Row = QueueEntry | RemoteTrack;
  const rows: Row[] = remote ? [...queue, ...remote.state.history] : queue;

  return (
    <>
      <BlurredArtworkBackground uri={coverUrl} />
      <View pointerEvents="none" style={styles.backgroundOverlaySecondary} />
      {rows.length ? (
        <GestureDetector gesture={queueScrollGesture}>
          <FlatList<Row>
            data={rows}
            keyExtractor={(item, index) =>
              'id' in item
                ? item.id
                : JSON.stringify([index, item.artist, item.name])
            }
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 16 }}
            windowSize={remote ? 3 : undefined}
            renderItem={({ item, index }) => {
              if (!('id' in item) && !('playing' in item)) {
                return (
                  <>
                    {index === queue.length && (
                      <Text
                        style={{
                          color: '#FFFFFF',
                          fontSize: 20,
                          fontWeight: '500',
                          padding: 16,
                        }}
                      >
                        History
                      </Text>
                    )}
                    <HistoryItem
                      item={{ type: 'history', track: item }}
                      active={false}
                    />
                  </>
                );
              }
              const position: 'before' | 'after' =
                index < currentIndex ? 'before' : 'after';
              return (
                <>
                  {index === currentIndex && (
                    <View
                      style={{
                        paddingHorizontal: 16,
                        paddingVertical: 8,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <Text
                        style={{
                          color: '#FFFFFF',
                          fontSize: 18,
                          fontWeight: '500',
                        }}
                      >
                        Now Playing
                      </Text>
                    </View>
                  )}
                  <QueueItem
                    item={item}
                    navigation={navigation}
                    index={index}
                    position={position}
                    active={index === currentIndex}
                  />
                  {index === currentIndex &&
                  queue.length !== currentIndex + 1 ? (
                    <View
                      style={{
                        paddingHorizontal: 16,
                        paddingVertical: 8,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <Text
                        style={{
                          color: '#FFFFFF',
                          fontSize: 18,
                          fontWeight: '500',
                        }}
                      >
                        Next Up
                      </Text>
                    </View>
                  ) : null}
                </>
              );
            }}
          />
        </GestureDetector>
      ) : (
        <View
          style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 16 }}>
            No queue available
          </Text>
        </View>
      )}
    </>
  );
}

function CastScreen({
  styles,
  isVisible,
  coverUrl,
  scrollGesture,
}: {
  styles: { [style: string]: { [key: string]: any } };
  isVisible: boolean;
  coverUrl: string | null;
  scrollGesture: AnyGesture;
}) {
  const local = useAudioPlayer();
  const remote = useRemote(s => s.session);
  const { castState, castEndSession, refreshDevices } = local;
  const isCasting = !remote && local.isCasting;
  const castDevices = remote
    ? remote.state.devices.map(name => ({
        id: name,
        name,
        modelName: undefined,
      }))
    : local.castDevices;
  const connectedCastDevice = remote
    ? { id: remote.state.device, name: remote.state.device }
    : local.connectedCastDevice;
  const {
    enabled: btEnabled,
    devices: phoneDevices,
    hasPermission: btHasPermission,
    activeDevice: activeBtDevice,
    refresh: refreshBluetooth,
    requestPermission: requestBtPermission,
  } = useBluetoothOutput();
  const btDevices = remote ? [] : phoneDevices;
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [connectingBt, setConnectingBt] = useState<string | null>(null);
  const {
    theme: { colors },
  } = useAppTheme();

  // One refresh button covers every output device in the list (Cast + Bluetooth).
  const refreshAll = useCallback(() => {
    refreshDevices();
    refreshBluetooth();
  }, [refreshDevices, refreshBluetooth]);

  const connectBtDevice = useCallback(
    async (address: string) => {
      if (connectingBt) return;
      setConnectingBt(address);
      try {
        const res = await SystemUi.connectBluetoothDevice(address);
        if (!res?.connected && !res?.openedSettings) {
          Alert.alert('Bluetooth', 'Could not connect to this device.');
        }
      } catch (e) {
        if ((e as { code?: string })?.code === 'NO_PERM') {
          // Permission was revoked/denied — route into the grant flow instead of a dead-end alert.
          requestBtPermission();
        } else {
          Alert.alert('Bluetooth', e instanceof Error ? e.message : String(e));
        }
      } finally {
        setConnectingBt(null);
        refreshBluetooth();
      }
    },
    [connectingBt, refreshBluetooth, requestBtPermission],
  );

  const playingFrom = remote
    ? {
        icon: <Monitor size={32} color="#FFFFFF" />,
        label: remote.desktop.name,
        detail: remote.desktop.name + ' · ' + remote.state.device,
      }
    : isCasting && connectedCastDevice
    ? {
        icon: <Cast size={32} color="#FFFFFF" />,
        label: 'Google Cast',
        detail: connectedCastDevice.name as string | null,
      }
    : activeBtDevice
    ? {
        icon: <Bluetooth size={32} color="#FFFFFF" />,
        label: 'Bluetooth',
        detail: activeBtDevice.name,
      }
    : {
        icon: <Smartphone size={32} color="#FFFFFF" />,
        label: 'This phone',
        detail: null as string | null,
      };

  const castStatusText =
    castState === 'no_devices_available'
      ? 'No Cast devices found'
      : 'Searching for Cast devices...';
  const btPermissionNeeded =
    !remote &&
    Platform.OS === 'android' &&
    Number(Platform.Version) >= 31 &&
    !btHasPermission;
  const btStatusText = !btEnabled
    ? 'Bluetooth is off — turn it on in system settings'
    : 'No paired Bluetooth devices';
  const hasDevices = castDevices.length > 0 || btDevices.length > 0;
  // When permission is missing the grant row below explains the empty Bluetooth
  // side on its own — don't double up with a status line.
  const emptyStateLines = remote
    ? 'No outputs available'
    : [castStatusText, btPermissionNeeded ? null : btStatusText]
        .filter(Boolean)
        .join('\n');

  return (
    <Animated.View
      style={[
        styles.lyricsScreen,
        isVisible && styles.lyricsScreenOpen,
        {
          transitionProperty: ['opacity', 'transform'],
          transitionDuration: '200ms',
          transitionTimingFunction: 'ease-in-out',
        },
      ]}
    >
      <BlurredArtworkBackground uri={coverUrl} />
      <View pointerEvents="none" style={styles.backgroundOverlaySecondary} />
      <View
        style={{
          backgroundColor: colors.secondLayerThin,
          borderWidth: 1,
          borderColor: colors.subtle,
          borderRadius: 16,
          padding: 20,
          gap: 6,
          marginHorizontal: 16,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#b3b3b3', fontSize: 16 }}>Playing From</Text>
            <Text style={{ color: '#FFFFFF', fontSize: 20, fontWeight: '500' }}>
              {playingFrom.detail || playingFrom.label}
            </Text>
          </View>
          {playingFrom.icon}
        </View>
      </View>
      <GestureDetector gesture={scrollGesture}>
        <ScrollView
          style={{ flex: 1, paddingHorizontal: 8 }}
          contentContainerStyle={{}}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              marginTop: 12,
              marginLeft: 8,
            }}
          >
            <Text
              style={{
                color: '#FFFFFF',
                fontSize: 24,
                fontWeight: '500',
                paddingHorizontal: 0,
                paddingBottom: 8,
              }}
            >
              Devices
            </Text>
            {!remote && (
              <TouchableScale onPress={() => refreshAll()}>
                <RefreshCw size={20} color="#FFFFFF" />
              </TouchableScale>
            )}
          </View>
          {remote && !remote.desktop.guest && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 24,
                padding: 12,
              }}
            >
              <Pressable
                hitSlop={10}
                accessibilityLabel={remote.state.muted ? 'Unmute' : 'Mute'}
                onPress={() =>
                  sendRemote(remote.state.muted ? 'unmute' : 'mute')
                }
              >
                {remote.state.muted ? (
                  <VolumeX color="white" />
                ) : (
                  <Volume2 color="white" />
                )}
              </Pressable>
              <Pressable
                hitSlop={10}
                accessibilityLabel="Volume down"
                onPress={() =>
                  sendRemote('volume=' + Math.max(0, remote.state.volume - 5))
                }
              >
                <Minus color="white" />
              </Pressable>
              <Text style={{ color: 'white' }}>{remote.state.volume}%</Text>
              <Pressable
                hitSlop={10}
                accessibilityLabel="Volume up"
                onPress={() =>
                  sendRemote('volume=' + Math.min(100, remote.state.volume + 5))
                }
              >
                <Plus color="white" />
              </Pressable>
            </View>
          )}
          {isCasting && connectedCastDevice && (
            <View
              style={{
                backgroundColor: 'rgba(255,255,255,0.08)',
                borderRadius: 12,
                padding: 12,
                gap: 8,
              }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 14 }}>
                Connected to {connectedCastDevice.name}
              </Text>
              <Pressable
                onPress={() => castEndSession()}
                style={{
                  backgroundColor: '#ef4444',
                  borderRadius: 8,
                  paddingVertical: 8,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>
                  Disconnect
                </Text>
              </Pressable>
            </View>
          )}
          {!remote && castState === 'connecting' && (
            <ActivityIndicator color="#FFFFFF" />
          )}
          {btPermissionNeeded && (
            <Pressable
              onPress={() => requestBtPermission()}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                backgroundColor: 'rgba(255,255,255,0.08)',
                borderRadius: 12,
                padding: 12,
                borderWidth: 1,
                borderColor: 'rgba(34,197,94,0.45)',
              }}
            >
              <Bluetooth size={20} color="#FFFFFF" />
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#FFFFFF', fontSize: 15 }}>
                  Bluetooth access needed
                </Text>
                <Text style={{ color: '#b3b3b3', fontSize: 12 }}>
                  Tap to allow listing and connecting devices
                </Text>
              </View>
              <Text
                style={{ color: '#22c55e', fontSize: 12, fontWeight: '600' }}
              >
                Grant
              </Text>
            </Pressable>
          )}
          {!hasDevices ? (
            <View style={styles.lyricsCenterState}>
              <Text style={styles.lyricsStateText}>{emptyStateLines}</Text>
            </View>
          ) : (
            <>
              {castDevices.length === 0 && (
                <Text style={[styles.lyricsStateText, { paddingVertical: 4 }]}>
                  {castStatusText}
                </Text>
              )}
              {castDevices.map(d => (
                <Pressable
                  key={d.id}
                  disabled={remote?.desktop.guest}
                  onPress={async () => {
                    setLoadingId(d.id);
                    try {
                      if (remote)
                        await sendRemote(
                          'device=' + encodeURIComponent(d.name),
                        );
                      else await local.castStartSession(d.id);
                    } catch (e) {
                      Alert.alert(
                        'Cast failed',
                        e instanceof Error ? e.message : String(e),
                      );
                    } finally {
                      setLoadingId(null);
                    }
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    padding: 12,
                  }}
                >
                  {remote ? (
                    <Monitor size={20} color="#FFFFFF" />
                  ) : (
                    <Cast size={20} color="#FFFFFF" />
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#FFFFFF', fontSize: 15 }}>
                      {d.name}
                    </Text>
                    {d.modelName ? (
                      <Text style={{ color: '#b3b3b3', fontSize: 12 }}>
                        {d.modelName}
                      </Text>
                    ) : null}
                    {connectedCastDevice?.id === d.id ? (
                      <Text style={{ color: '#22c55e', fontSize: 12 }}>
                        Connected
                      </Text>
                    ) : null}
                  </View>
                  {loadingId === d.id ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : null}
                </Pressable>
              ))}
              {!remote && btDevices.length === 0 && !btPermissionNeeded && (
                <Text style={[styles.lyricsStateText, { paddingVertical: 4 }]}>
                  {btStatusText}
                </Text>
              )}
              {btDevices.map(d => (
                <Pressable
                  key={d.address}
                  disabled={d.connected || connectingBt !== null}
                  onPress={() => connectBtDevice(d.address)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    padding: 12,
                    opacity: d.connected ? 0.75 : 1,
                  }}
                >
                  <Bluetooth size={20} color="#FFFFFF" />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#FFFFFF', fontSize: 15 }}>
                      {d.name}
                    </Text>
                    {d.connected && !d.active ? (
                      <Text style={{ color: '#b3b3b3', fontSize: 12 }}>
                        Connected for calls
                      </Text>
                    ) : null}
                    {d.connected ? (
                      <Text style={{ color: '#22c55e', fontSize: 12 }}>
                        Connected
                      </Text>
                    ) : null}
                  </View>
                  {connectingBt === d.address ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : null}
                </Pressable>
              ))}
            </>
          )}
        </ScrollView>
      </GestureDetector>
    </Animated.View>
  );
}

function LyricsScreen({
  remoteTrack,
  styles,
  isVisible,
  coverUrl,
  currentTime,
  currentStationSong,
  currentSong,
  currentStation,
  seek,
  inline,
}: {
  remoteTrack?: { artist: string; name: string } | null;
  styles: { [style: string]: { [key: string]: any } };
  isVisible: boolean;
  coverUrl: string | null;
  title: string;
  subtitle: string;
  setActiveSubScreen(screen: 'player' | 'lyrics' | 'queue' | 'cast'): void;
  navigation: any;
  currentTime: number;
  currentStationSong: { track: TrackInfo; albumArt: AlbumArtResult } | null;
  currentSong: SubsonicSong | null;
  currentStation: Station | null;
  seek(time: number): void;
  inline?: boolean;
}) {
  const [lyricsResult, setLyricsResult] = useState<LyricsResult | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsError, setLyricsError] = useState<string | null>(null);
  const lyricsScrollRef = useRef<ScrollViewInstance | null>(null);
  const lyricLineOffsetsRef = useRef<Record<number, number>>({});

  const lyricsArtist =
    remoteTrack?.artist ??
    formatArtists(currentSong?.artists || []) ??
    currentStationSong?.track.artist.trim() ??
    '';
  const lyricsTitle =
    remoteTrack?.name ??
    currentSong?.title?.trim() ??
    currentStationSong?.track.title.trim() ??
    '';
  const lyricsTrackKey = remoteTrack
    ? JSON.stringify([lyricsArtist, lyricsTitle])
    : currentSong
    ? `${currentSong.id}:${lyricsArtist}:${lyricsTitle}`
    : currentStation
    ? `${currentStation.id}:${lyricsArtist}:${lyricsTitle}`
    : null;

  const canSync = Boolean(currentSong || remoteTrack);
  const syncedLyrics = canSync ? lyricsResult?.syncedLyrics : null;
  const plainLyrics = lyricsResult?.lyrics ?? null;
  const activeLyricIndex = useMemo(() => {
    if (!syncedLyrics || syncedLyrics.length === 0) return -1;
    let index = -1;
    for (let i = 0; i < syncedLyrics.length; i += 1) {
      if (currentTime >= syncedLyrics[i].time) {
        index = i;
      } else {
        break;
      }
    }
    return index;
  }, [currentTime, syncedLyrics]);

  useEffect(() => {
    if (!isVisible || activeLyricIndex < 0) return;

    const y = lyricLineOffsetsRef.current[activeLyricIndex];
    if (typeof y !== 'number') return;

    lyricsScrollRef.current?.scrollTo({
      y: Math.max(0, y - 140),
      animated: true,
    });
  }, [activeLyricIndex, isVisible]);

  useEffect(() => {
    let isMounted = true;

    if (!lyricsTrackKey || !lyricsArtist || !lyricsTitle) {
      setLyricsResult(null);
      setLyricsError(null);
      setLyricsLoading(false);
      return;
    }

    const loadLyrics = async () => {
      try {
        setLyricsLoading(true);
        setLyricsError(null);
        lyricLineOffsetsRef.current = {};

        const result = await fetchTrackDataCached(
          `${lyricsArtist} - ${lyricsTitle}`,
          lyricsArtist,
          lyricsTitle,
        );

        if (!isMounted) return;

        setLyricsResult(
          canSync
            ? result.lyrics
            : {
                ...result.lyrics,
                source:
                  result.lyrics.source &&
                  result.lyrics.source.replace(' (synced)', ''),
              },
        );

        if (!result.lyrics.lyrics && !result.lyrics.syncedLyrics) {
          setLyricsError(result.lyrics.error ?? 'Lyrics not found');
        }
      } catch {
        if (!isMounted) return;
        setLyricsResult(null);
        setLyricsError('Failed to load lyrics');
      } finally {
        if (!isMounted) return;
        setLyricsLoading(false);
      }
    };

    loadLyrics();

    return () => {
      isMounted = false;
    };
  }, [
    canSync,
    lyricsTrackKey,
    lyricsArtist,
    lyricsTitle,
    currentStationSong,
    currentSong,
    currentStation,
  ]);

  if (inline) {
    return (
      <View style={{ flex: 1, overflow: 'hidden' }}>
        <View style={styles.lyricsHeader}>
          <Text style={styles.lyricsHeaderText}>LYRICS</Text>
          {syncedLyrics && syncedLyrics.length > 0 && (
            <Text style={styles.lyricsHeaderSynced}>Synced</Text>
          )}
        </View>
        {lyricsLoading ? (
          <View style={styles.lyricsCenterState}>
            <ActivityIndicator color="#FFFFFF" />
            <Text style={styles.lyricsStateText}>Loading lyrics...</Text>
          </View>
        ) : lyricsError ? (
          <View style={styles.lyricsCenterState}>
            <Text style={styles.lyricsStateText}>{lyricsError}</Text>
          </View>
        ) : syncedLyrics && syncedLyrics.length > 0 ? (
          <ScrollView
            ref={lyricsScrollRef}
            style={styles.lyricsScroll}
            contentContainerStyle={styles.syncedLyricsContent}
          >
            {syncedLyrics.map((line, index) => (
              <Animated.Text
                key={`${line.time}-${line.text}`}
                suppressHighlighting
                onPress={() => {
                  if (!currentSong || !line.time) return;
                  seek(line.time);
                }}
                onLayout={event => {
                  lyricLineOffsetsRef.current[index] =
                    event.nativeEvent.layout.y;
                }}
                style={[
                  styles.syncedLyricLine,
                  index === activeLyricIndex && styles.syncedLyricLineActive,
                  {
                    transitionProperty: ['transform', 'color'],
                    transitionDuration: '500ms',
                    transitionTimingFunction: 'ease-in-out',
                  },
                ]}
              >
                {line.text}
              </Animated.Text>
            ))}
          </ScrollView>
        ) : plainLyrics ? (
          <ScrollView
            style={styles.lyricsScroll}
            contentContainerStyle={styles.plainLyricsContent}
          >
            <Text style={styles.plainLyricsText}>{plainLyrics}</Text>
          </ScrollView>
        ) : (
          <View style={styles.lyricsCenterState}>
            <Text style={styles.lyricsStateText}>
              No lyrics available for this track.
            </Text>
          </View>
        )}

        {lyricsResult?.source && (
          <View style={styles.lyricsFooter}>
            <Text style={styles.lyricsSourceText}>
              Source: {lyricsResult?.source ?? 'Unknown'}
            </Text>
          </View>
        )}
      </View>
    );
  }

  return (
    <Animated.View
      style={[
        styles.lyricsScreen,
        isVisible && styles.lyricsScreenOpen,
        {
          transitionProperty: ['opacity', 'transform'],
          transitionDuration: '200ms',
          transitionTimingFunction: 'ease-in-out',
        },
      ]}
    >
      {coverUrl ? (
        <Image
          source={{ uri: coverUrl }}
          style={styles.backgroundArtwork}
          blurRadius={46}
        />
      ) : (
        <View
          style={[styles.backgroundArtwork, { backgroundColor: '#000000' }]}
        />
      )}
      <View pointerEvents="none" style={styles.backgroundOverlaySecondary} />
      {lyricsLoading ? (
        <View style={styles.lyricsCenterState}>
          <ActivityIndicator color="#FFFFFF" />
          <Text style={styles.lyricsStateText}>Loading lyrics...</Text>
        </View>
      ) : lyricsError ? (
        <View style={styles.lyricsCenterState}>
          <Text style={styles.lyricsStateText}>{lyricsError}</Text>
        </View>
      ) : syncedLyrics && syncedLyrics.length > 0 ? (
        <ScrollView
          ref={lyricsScrollRef}
          style={styles.lyricsScroll}
          contentContainerStyle={styles.syncedLyricsContent}
        >
          {syncedLyrics.map((line, index) => (
            <Animated.Text
              key={`${line.time}-${line.text}`}
              suppressHighlighting
              onPress={() => {
                if (!currentSong || !line.time) return;
                seek(line.time);
              }}
              onLayout={event => {
                lyricLineOffsetsRef.current[index] = event.nativeEvent.layout.y;
              }}
              style={[
                styles.syncedLyricLine,
                index === activeLyricIndex && styles.syncedLyricLineActive,
                {
                  transitionProperty: ['transform', 'color'],
                  transitionDuration: '500ms',
                  transitionTimingFunction: 'ease-in-out',
                },
              ]}
            >
              {line.text}
            </Animated.Text>
          ))}
        </ScrollView>
      ) : plainLyrics ? (
        <ScrollView
          style={styles.lyricsScroll}
          contentContainerStyle={styles.plainLyricsContent}
        >
          <Text style={styles.plainLyricsText}>{plainLyrics}</Text>
        </ScrollView>
      ) : (
        <View style={styles.lyricsCenterState}>
          <Text style={styles.lyricsStateText}>
            No lyrics available for this track.
          </Text>
        </View>
      )}

      {lyricsResult?.source && (
        <View style={styles.lyricsFooter}>
          <Text style={styles.lyricsSourceText}>
            Source: {lyricsResult?.source ?? 'Unknown'}
          </Text>
        </View>
      )}
    </Animated.View>
  );
}

function NowPlayingScreen({
  navigation,
}: NativeStackScreenProps<RootStackParamList, 'NowPlaying'>) {
  const {
    theme: { colors, shadows },
  } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [progressBarWidth, setProgressBarWidth] = useState(1);
  const [isDraggingSeek, setIsDraggingSeek] = useState(false);
  const [seekPreviewRatio, setSeekPreviewRatio] = useState(0);
  const [activeSubScreen, setActiveSubScreen] = useState<
    'player' | 'lyrics' | 'queue' | 'cast'
  >('player');
  const {
    local,
    remote,
    remoteTrack,
    coverUrl,
    currentSong,
    currentStation,
    currentStationSong,
    canControl,
    isPlaying,
    playNext,
    playPrevious,
    resume,
    pause,
    currentTime,
  } = usePlaybackTarget();
  const openedOnDesktop = useRef(Boolean(remote));
  useEffect(() => {
    if (openedOnDesktop.current && !remote) navigation.goBack();
  }, [navigation, remote]);
  const {
    transcodingError,
    transcodingRetryAvailable,
    retryCurrentTrackOriginal,
    duration,
    isSeekable,
    shuffle,
    repeat,
    toggleShuffle,
    setRepeat,
    seek,
    queue,
    stationPlayHistory,
  } = local;
  const { connectedCastDevice } = local;
  // Same source of truth as the Cast screen's "Playing from" row.
  const { activeDevice: activeBtDevice } = useBluetoothOutput();
  const translateY = useSharedValue(0);
  // Native gestures for the scrollable sub-screens. The sheet's pan gesture waits for
  // these to fail, so a vertical drag that starts inside a list scrolls the list instead
  // of dragging the whole player down.
  const queueScrollGesture = useNativeGesture();
  const castScrollGesture = useNativeGesture();
  const historyScrollGesture = useNativeGesture();

  // Mount with delay so close animation can finish before unmount (except main player)
  const { shouldMount: shouldMountLyrics, isVisible: isLyricsVisible } =
    useDelayedMount(activeSubScreen === 'lyrics');
  const { shouldMount: shouldMountCast, isVisible: isCastVisible } =
    useDelayedMount(activeSubScreen === 'cast');
  const { shouldMount: shouldMountQueue, isVisible: isQueueVisible } =
    useDelayedMount(activeSubScreen === 'queue');

  // Stations have no lyrics, so the lyrics toggle is hidden while one is
  // playing. Bail out of the lyrics view if playback switches to a station
  // with it open, otherwise there would be no way back to the player.
  useEffect(() => {
    if (
      (currentStation || (remote && !remoteTrack)) &&
      activeSubScreen === 'lyrics'
    ) {
      setActiveSubScreen('player');
    }
  }, [activeSubScreen, currentStation, remote, remoteTrack]);

  // Artwork shrink animation: 0 = full artwork, 1 = shrunk to mini thumbnail
  const artworkAnim = useSharedValue(0);
  // 0 = framed square artwork, 1 = full-bleed Canvas video. Driven by the
  // first rendered video frame so the frame only disappears when the canvas
  // is actually visible.
  const immersiveAnim = useSharedValue(0);

  useEffect(() => {
    artworkAnim.value = withTiming(isLyricsVisible ? 1 : 0, {
      duration: 350,
      easing: Easing.out(Easing.cubic),
    });
  }, [isLyricsVisible]);

  const artworkImageAnimStyle = useAnimatedStyle(() => ({
    opacity:
      interpolate(artworkAnim.value, [0, 0.5], [1, 0], Extrapolation.CLAMP) *
      (1 - immersiveAnim.value),
    transform: [
      {
        scale:
          interpolate(
            artworkAnim.value,
            [0, 1],
            [1, 0.9],
            Extrapolation.CLAMP,
          ) *
          (1 - 0.18 * immersiveAnim.value),
      },
    ],
  }));

  // A slight settle while the video fades in, so the change of scale reads as
  // the artwork growing out of its frame rather than a hard cut.
  const immersiveCanvasAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1.06 - 0.06 * immersiveAnim.value }],
  }));

  // An animated favicon gets the same settle, plus a fade so it does not pop in
  // over the framed artwork while the probe/render is still settling.
  const faviconCanvasAnimStyle = useAnimatedStyle(() => ({
    opacity: immersiveAnim.value,
    transform: [{ scale: 1.06 - 0.06 * immersiveAnim.value }],
  }));

  const immersiveScrimAnimStyle = useAnimatedStyle(() => ({
    opacity: immersiveAnim.value,
  }));

  const lyricsInlineAnimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      artworkAnim.value,
      [0.3, 0.8],
      [0, 1],
      Extrapolation.CLAMP,
    ),
  }));

  const miniArtworkAnimStyle = useAnimatedStyle(() => ({
    width: interpolate(
      artworkAnim.value,
      [0.3, 1],
      [0, 48],
      Extrapolation.CLAMP,
    ),
    height: interpolate(
      artworkAnim.value,
      [0.3, 1],
      [0, 48],
      Extrapolation.CLAMP,
    ),
    opacity: interpolate(
      artworkAnim.value,
      [0.3, 1],
      [0, 1],
      Extrapolation.CLAMP,
    ),
    marginRight: interpolate(
      artworkAnim.value,
      [0.3, 1],
      [0, 12],
      Extrapolation.CLAMP,
    ),
    borderRadius: 8,
    overflow: 'hidden' as const,
  }));

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    opacity: interpolate(
      translateY.value,
      [0, 300],
      [1, 0],
      Extrapolation.CLAMP,
    ),
  }));

  // Slides the screen down while fading, then navigates back once the
  // animation has completed. Used by the drag, the close button and the
  // hardware back button so every close path fades.
  const closePlayer = useCallback(() => {
    translateY.value = withTiming(
      800,
      { duration: 400, easing: Easing.in(Easing.cubic) },
      isFinished => {
        if (isFinished) scheduleOnRN(navigation.goBack);
      },
    );
  }, [navigation.goBack, translateY]);

  const panGesture = usePanGesture({
    activeOffsetY: [-100, 100],
    onUpdate(e) {
      // Only allow dragging down
      translateY.value = Math.max(0, translateY.value + e.changeY);
    },
    onDeactivate(e) {
      const shouldDismiss =
        translateY.value > DISMISS_THRESHOLD ||
        e.velocityY > VELOCITY_THRESHOLD;

      if (shouldDismiss) {
        scheduleOnRN(closePlayer);
      } else {
        translateY.value = withSpring(0, {
          damping: 25,
          stiffness: 300,
          mass: 1,
          overshootClamping: true,
        });
      }
    },
    requireToFail: (() => {
      if (activeSubScreen === 'cast') {
        return castScrollGesture;
      } else if (activeSubScreen === 'queue') {
        if (remote || (currentSong && queue.length > 0)) {
          return queueScrollGesture;
        } else if (stationPlayHistory.length) {
          return historyScrollGesture;
        }
      }
    })(),
  });

  const { isFavourite, toggleFavourite } = useFavourites();

  const title =
    remoteTrack?.name ??
    currentSong?.title ??
    currentStationSong?.track.title.trim() ??
    currentStation?.name ??
    'Nothing is playing';
  const subtitle = remote
    ? remoteTrack?.artist || remote.desktop.name
    : currentSong?.artists
    ? formatArtists(currentSong?.artists || [])
    : currentStationSong?.track.artist.trim() ?? '';

  // Canvas: animated album artwork resolved from Apple Music / Tidal. Only the
  // full player requests it; the mini/queue artwork stays static.
  const canvasArtist = currentSong
    ? formatArtists(currentSong.artists || []) ||
      currentSong.artist ||
      currentSong.displayArtist ||
      ''
    : currentStationSong?.track.artist.trim() ?? '';
  const canvasAlbum =
    currentSong?.album ?? currentStationSong?.albumArt.album ?? '';

  // Streams advertise no artwork format, so a station's favicon can be an
  // animated GIF or WebP and still look exactly like a still one. Probe it,
  // and when the favicon is the artwork on screen and it moves, show it as a
  // full-bleed Canvas instead of a framed square.
  const canvasEnabled = useCanvasPreferences(state => state.enabled);
  const stationFavicon = currentSong ? null : currentStation?.favicon || null;
  const trackArtwork = currentStationSong?.albumArt.imageUrl ?? null;
  const faviconIsArtwork = stationFavicon !== null && !trackArtwork;
  const animatedFavicon = useAnimatedFavicon(
    faviconIsArtwork ? stationFavicon : null,
    canvasEnabled,
  );

  const {
    artwork: canvasArtwork,
    onError: advanceCanvasCandidate,
    onReady: markCanvasPlayable,
  } = useCanvasArtwork({
    title,
    artist: canvasArtist,
    album: canvasAlbum,
    // A moving favicon already is the station's animation; don't spend a
    // provider lookup on it.
    enabled: !remote && animatedFavicon.url === null,
  });

  const canvasUrl = canvasArtwork ? preferredAnimationUrl(canvasArtwork) : null;
  const [readyCanvasUrl, setReadyCanvasUrl] = useState<string | null>(null);
  const [readyFaviconUrl, setReadyFaviconUrl] = useState<string | null>(null);
  // Ready is keyed by URL, so a new track or fallback candidate resets the
  // frame until its own first frame has rendered.
  const isFaviconCanvas =
    animatedFavicon.url !== null && readyFaviconUrl === animatedFavicon.url;
  const isCanvasImmersive =
    isFaviconCanvas || (canvasUrl !== null && readyCanvasUrl === canvasUrl);

  useEffect(() => {
    immersiveAnim.value = withTiming(isCanvasImmersive ? 1 : 0, {
      duration: 700,
      easing: Easing.inOut(Easing.cubic),
    });
  }, [immersiveAnim, isCanvasImmersive]);

  const handleCanvasReady = useCallback(() => {
    if (canvasUrl) setReadyCanvasUrl(canvasUrl);
    markCanvasPlayable();
  }, [canvasUrl, markCanvasPlayable]);

  const handleCanvasError = useCallback(() => {
    setReadyCanvasUrl(null);
    advanceCanvasCandidate();
  }, [advanceCanvasCandidate]);

  const progress =
    duration > 0 ? Math.max(0, Math.min(currentTime / duration, 1)) : 0;
  const visualProgress = isDraggingSeek ? seekPreviewRatio : progress;

  const updateSeekPreview = (event: GestureResponderEvent) => {
    if (!isSeekable || duration <= 0 || progressBarWidth <= 0) {
      return;
    }

    const nextRatio = Math.max(
      0,
      Math.min(event.nativeEvent.locationX / progressBarWidth, 1),
    );
    setSeekPreviewRatio(nextRatio);
  };

  const commitSeek = () => {
    if (!isSeekable || duration <= 0) {
      setIsDraggingSeek(false);
      return;
    }

    seek(seekPreviewRatio * duration);
    setIsDraggingSeek(false);
  };

  const handleRepeatPress = async () => {
    if (repeat === 'off') {
      setRepeat('track');
      return;
    }

    if (repeat === 'track') {
      setRepeat('queue');
      return;
    }

    setRepeat('off');
  };

  const repeatColor = repeat === 'off' ? '#b3b3b3' : '#FFFFFF';
  const songBitDepth = currentSong?.bitDepth || 0;
  const songSamplingRate = currentSong?.samplingRate || 0;
  const songQuality = formatAudioQuality(currentSong);
  const stationBitrate = currentStation?.bitrate || 0;
  const [isCodecSynced, setCodecSynced] = useState(false);
  const [usbDirect, setUsbDirect] = useState(false);
  const [syncCheckNonce, setSyncCheckNonce] = useState(0);
  const btSyncRetryKeyRef = useRef<string | null>(null);

  useEffect(() => {
    async function checkSync() {
      setCodecSynced(false);
      setUsbDirect(false);
      // Bluetooth
      try {
        const c = await BtCodec.getCurrentCodecInfo();
        if (
          c.bitsPerSample === songBitDepth &&
          c.sampleRate === songSamplingRate
        )
          setCodecSynced(true);
      } catch {}
      // USB - best-effort DIRECT flag from UsbAudioModule playback state
      try {
        const { UsbAudio } = await import('../utils/usbAudio');
        const st = await UsbAudio.getPlaybackState();
        if (
          st?.exclusiveGranted &&
          st?.directSupported &&
          st?.appliedSampleRate === songSamplingRate &&
          st?.appliedBitDepth === songBitDepth
        )
          setUsbDirect(true);
        // also update on live param changes
        const sub = UsbAudio.addListener('UsbAudioParamsApplied', (p: any) => {
          if (
            p.appliedSampleRate === songSamplingRate &&
            p.appliedBitDepth === songBitDepth &&
            p.directSupported
          )
            setUsbDirect(true);
          else setUsbDirect(false);
        });
        return () => sub.remove();
      } catch {}
    }
    const cleanup = checkSync();
    // Bluetooth codecs settle a moment after connect — and the player applies
    // preferred params on retries — so re-run this check once per device+song
    // after those retries have had time to land. The key guard keeps it to a
    // single retry instead of an endless polling loop.
    let retry: ReturnType<typeof setTimeout> | null = null;
    const retryKey = `${
      activeBtDevice?.address ?? ''
    }:${songBitDepth}:${songSamplingRate}`;
    if (activeBtDevice && btSyncRetryKeyRef.current !== retryKey) {
      btSyncRetryKeyRef.current = retryKey;
      retry = setTimeout(() => setSyncCheckNonce(n => n + 1), 5000);
    }
    return () => {
      if (retry) clearTimeout(retry);
      (cleanup as any)?.then?.((fn: any) => fn?.());
    };
  }, [songBitDepth, songSamplingRate, activeBtDevice?.address, syncCheckNonce]);

  const isCdQuality =
    (songBitDepth === 16 && songSamplingRate === 44100) ||
    stationBitrate === 1411;
  const isLosslessQuality =
    songBitDepth > 16 || songSamplingRate > 44100 || stationBitrate > 1411;

  const { isStarred, star, unstar } = useLibrary();
  const { playlists, addSongToPlaylist } = usePlaylists();
  const { openFlyout } = useFlyout();
  const { collections, addStationToCollection } = useCurations();
  const { openSaveToSlotMenu } = useCarHomeSlots();

  const openAddToPlaylistMenu = (song: SubsonicSong) => {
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
  };

  const openSongMenu = (song: SubsonicSong) => {
    const songIsStarred = isStarred(song.id, 'song');

    // Server-side album/artist/favourite actions do not exist for files that
    // live on the device. Show their origin instead of failing requests.
    if (isLocalSong(song)) {
      openFlyout({
        title: song.title,
        subtitle: `${song.artist} • ${song.album}`,
        coverUrl: getLocalArtworkUri(song) || undefined,
        actions: [
          {
            id: `local-${song.id}`,
            label: 'Stored on this device',
            disabled: true,
            onPress: () => undefined,
          },
        ],
      });
      return;
    }

    openFlyout({
      title: song.title,
      subtitle: `${song.artist} • ${song.album}`,
      coverUrl:
        getLocalArtworkUri(song) ||
        subsonicService.getCoverArtUrl(song.coverArt) ||
        undefined,
      actions: [
        {
          id: `album-${song.id}`,
          label: 'Go to album',
          icon: Disc3,
          onPress: async () => {
            try {
              const res = await subsonicService.getAlbum(song.albumId);
              if (res.success && res.data) {
                navigation.navigate(
                  ...([
                    'Main',
                    {
                      screen: 'Home',
                      params: {
                        screen: 'Album',
                        params: {
                          album: res.data as any,
                          pageTitle: song.album,
                        },
                      },
                    },
                    false,
                    true,
                  ] as never),
                );
              }
            } catch (err) {
              Alert.alert(
                'Failed to load album',
                err instanceof Error ? err.message : 'Please try again.',
              );
            }
          },
        },
        {
          id: `artist-${song.id}`,
          label: 'Go to artist',
          icon: User2,
          onPress: async () => {
            if (song.artists.length === 1) {
              navigation.navigate(
                ...([
                  'Main',
                  {
                    screen: 'Home',
                    params: {
                      screen: 'ArtistDetail',
                      params: {
                        artist: song.artists[0],
                        pageTitle: song.artists[0].name,
                      },
                    },
                  },
                  false,
                  true,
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
                        'Main',
                        {
                          screen: 'Home',
                          params: {
                            screen: 'ArtistDetail',
                            params: {
                              artist,
                              pageTitle: artist.name,
                            },
                          },
                        },
                        false,
                        true,
                      ] as never),
                    ),
                })),
              });
            }
          },
        },
        {
          id: `fav-${song.id}`,
          icon: songIsStarred ? HeartMinus : Heart,
          label: songIsStarred ? 'Remove from favourites' : 'Add to favourites',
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
          icon: ListMusic,
          label: 'Add to playlist',
          onPress: () => openAddToPlaylistMenu(song),
        },
        {
          id: `slot-${song.albumId}`,
          label: 'Save album to speed dial',
          icon: List,
          onPress: async () => {
            try {
              const res = await subsonicService.getAlbum(song.albumId);
              if (res.success && res.data) {
                openSaveToSlotMenu({ type: 'album', album: res.data as any });
              }
            } catch (err) {
              Alert.alert(
                'Failed to load album',
                err instanceof Error ? err.message : 'Please try again.',
              );
            }
          },
        },
      ],
    });
  };

  const openAddToCurationMenu = (station: Station) => {
    openFlyout({
      title: 'Add to curation',
      subtitle: station.name,
      actions: collections.length
        ? collections.map(collection => ({
            id: `collection-${collection.id}`,
            label: collection.name,
            onPress: async () => {
              try {
                addStationToCollection(collection.id, station);
              } catch (err) {
                Alert.alert(
                  'Failed to add station',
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
  };

  const openStationMenu = (station: Station) => {
    const stationIsStarred = isFavourite(station.id);

    openFlyout({
      title: station.name,
      actions: [
        {
          id: `fav-${station.id}`,
          label: stationIsStarred
            ? 'Remove from favourites'
            : 'Add to favourites',
          icon: stationIsStarred ? HeartMinus : Heart,
          onPress: async () => {
            toggleFavourite(station);
          },
        },
        {
          id: `playlist-${station.id}`,
          icon: ListMusic,
          label: 'Add to curation',
          onPress: () => openAddToCurationMenu(station),
        },
        {
          id: `slot-${station.id}`,
          label: 'Save to speed dial',
          icon: List,
          onPress: () => openSaveToSlotMenu({ type: 'station', station }),
        },
      ],
    });
  };

  useEffect(() => {
    const onBackPress = () => {
      if (activeSubScreen === 'player') {
        closePlayer();
      } else {
        setActiveSubScreen('player');
      }

      return true;
    };

    const backHandler = BackHandler.addEventListener(
      'hardwareBackPress',
      onBackPress,
    );

    return () => backHandler.remove();
  }, [activeSubScreen, closePlayer]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          flex: 1,
          backgroundColor: colors.background,
        },
        content: {
          flex: 1,
          paddingTop: insets.top + 8,
          paddingBottom: insets.bottom + 20,
          paddingHorizontal: 20,
        },
        backgroundArtwork: {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          filter: 'brightness(0.5)',
        },
        backgroundOverlay: {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.12)',
        },
        backgroundOverlaySecondary: {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.12)',
        },
        bottomControls: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          bottom: insets.bottom + 10,
          position: 'absolute',
          left: 0,
          right: 0,
          gap: 16,
          zIndex: 1001,
        },
        bottomRowButton: {
          borderRadius: 12,
          padding: 12,
          flexShrink: 0,
        },
        bottomRowButtonActive: {
          backgroundColor: colors.secondLayerThin,
          borderColor: colors.faint,
        },
        header: {
          alignSelf: 'stretch',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 16,
          minHeight: 44,
          minWidth: 0,
          overflow: 'hidden',
          zIndex: 1001,
        },
        dragHandle: {
          width: 44,
          height: 5,
          borderRadius: 999,
          backgroundColor: colors.secondLayerThin,
          marginBottom: 12,
        },
        headerRow: {
          alignSelf: 'stretch',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          minWidth: 0,
          overflow: 'hidden',
        },
        headerTextWrap: {
          flexGrow: 1,
          flexShrink: 1,
          flexBasis: 0,
          minWidth: 0,
          maxWidth: '100%',
          justifyContent: 'flex-start',
          alignItems: 'stretch',
          paddingHorizontal: 4,
          overflow: 'hidden',
        },
        headerTitle: {
          alignSelf: 'stretch',
          color: '#FFFFFF',
          fontSize: 14,
          fontWeight: '600',
          minWidth: 0,
          overflow: 'hidden',
        },
        headerSubtitle: {
          alignSelf: 'stretch',
          color: '#FFFFFF',
          fontSize: 11,
          minWidth: 0,
          overflow: 'hidden',
          opacity: 0.72,
        },
        closeButton: {
          width: 44,
          height: 44,
          borderRadius: 44,
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          backgroundColor: colors.secondLayerThin,
        },
        artworkWrap: {
          width: 'auto',
          flex: 1,
          minHeight: 0,
          marginBottom: 20,
          alignItems: 'center',
          justifyContent: 'center',
        },
        artwork: {
          width: '100%',
          aspectRatio: 1,
          borderRadius: 4,
          overflow: 'hidden',
        },
        fallbackArtworkText: {
          color: '#b3b3b3',
          fontSize: 14,
        },
        title: {
          color: '#FFFFFF',
          fontSize: 22,
          fontWeight: 'bold',
        },
        subtitle: {
          color: '#b3b3b3',
          fontSize: 15,
          marginTop: 6,
          fontWeight: 'medium',
        },
        trackMetaRow: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginTop: 'auto',
        },
        trackTextWrap: {
          justifyContent: 'center',
          flex: 1,
          minWidth: 0,
          paddingRight: 12,
        },
        favoriteButton: {
          flexShrink: 0,
        },
        trackActionRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
        },
        lyricsButton: {
          paddingVertical: 6,
          paddingHorizontal: 12,
          borderRadius: 999,
          backgroundColor: colors.secondLayerThin,
          borderColor: colors.faint,
          borderWidth: 1,
        },
        lyricsButtonText: {
          color: '#FFFFFF',
          fontSize: 12,
          fontWeight: '600',
        },
        lyricsScreen: {
          flex: 1,
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          overflow: 'hidden',
          paddingTop: insets.top + 76,
          paddingBottom: insets.bottom,
          transformOrigin: 'bottom',
          opacity: 0,
          pointerEvents: 'none',
          transform: [{ translateY: 20 }],
        },
        lyricsScreenOpen: {
          opacity: 1,
          pointerEvents: 'auto',
          transform: [{ translateY: 0 }],
        },
        lyricsCenterState: {
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 20,
          flexDirection: 'row',
          gap: 8,
        },
        lyricsStateText: {
          color: '#b3b3b3',
          textAlign: 'center',
          fontSize: 14,
        },
        lyricsScroll: {
          flex: 1,
        },
        syncedLyricsContent: {
          gap: 42,
        },
        syncedLyricLine: {
          fontSize: 26,
          lineHeight: 30,
          justifyContent: 'center',
          color: '#b3b3b3',
        },
        syncedLyricLineActive: {
          color: '#FFFFFF',
          fontWeight: '700',
          transform: [{ scale: 1.05 }],
          transformOrigin: 'left',
          textShadowColor: '#FFFFFF40',
          textShadowRadius: 10,
          textShadowOffset: { width: 1, height: 1 },
        },
        plainLyricsContent: {},
        plainLyricsText: {
          color: '#FFFFFF',
          fontSize: 16,
          lineHeight: 24,
        },
        lyricsFooter: {
          marginVertical: 12,
          alignItems: 'flex-end',
          justifyContent: 'center',
          gap: 10,
        },
        lyricsSourceText: {
          color: '#FFFFFF',
          opacity: 0.72,
          fontSize: 12,
        },
        lyricsBackButton: {
          paddingVertical: 7,
          paddingHorizontal: 12,
          borderRadius: 8,
          backgroundColor: colors.secondLayerThin,
        },
        lyricsBackButtonText: {
          color: '#FFFFFF',
          fontSize: 13,
          fontWeight: '600',
        },
        progressTapArea: {
          height: 32,
          justifyContent: 'center',
        },
        progressTrack: {
          height: 5,
          borderRadius: 999,
          backgroundColor: '#FFFFFF40',
          overflow: 'hidden',
        },
        progressFill: {
          height: '100%',
          backgroundColor: '#FFFFFF',
        },
        timeRow: {
          flexDirection: 'row',
          justifyContent: 'space-between',
          marginTop: 8,
          alignItems: 'center',
        },
        timeText: {
          color: '#b3b3b3',
          fontSize: 12,
          fontVariant: ['tabular-nums'],
        },
        qualityText: {
          color: '#b3b3b3',
          fontSize: 13,
          fontWeight: 'medium',
          flexShrink: 1,
          minWidth: 0,
        },
        qualityTextCD: {
          color: '#7DD3FC',
        },
        qualityTextLossless: {
          color: '#c2af00',
        },
        controlsRow: {
          marginTop: 4,
          paddingHorizontal: 4,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: currentSong ? 'space-between' : 'center',
        },
        iconButton: {
          width: 48,
          height: 48,
          borderRadius: 24,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: 'transparent',
        },
        playButton: {
          width: 72,
          height: 72,
          borderRadius: 36,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#FFFFFF',
        },
        disabled: {
          opacity: 0.5,
        },
        lyricsHeader: {
          height: 36,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
        },
        lyricsHeaderText: {
          fontWeight: 'semibold',
          fontSize: 12,
          color: '#FFFFFF',
          opacity: 0.72,
        },
        lyricsHeaderSynced: {
          fontWeight: 'semibold',
          fontSize: 12,
          color: '#FFFFFF',
          opacity: 0.88,
          paddingVertical: 3,
          paddingHorizontal: 10,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: '#FFFFFF40',
        },
      }),
    [
      colors.background,
      colors.secondLayerThin,
      colors.faint,
      insets.top,
      insets.bottom,
      shadows.glass,
      currentSong,
    ],
  );

  return (
    <GestureDetector gesture={panGesture}>
      <Animated.View style={[styles.root, animatedStyle]}>
        {coverUrl ? (
          <View style={StyleSheet.absoluteFill}>
            <Image
              source={{ uri: coverUrl }}
              style={styles.backgroundArtwork}
              blurRadius={46}
            />
          </View>
        ) : null}
        {animatedFavicon.url ? (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, faviconCanvasAnimStyle]}
          >
            {/* Favicons are transparent squares, so the Canvas sits on its own
                opaque bed instead of the blurred backdrop behind it. */}
            <View
              style={[StyleSheet.absoluteFill, { backgroundColor: '#000000' }]}
            >
              <Image
                key={animatedFavicon.url}
                source={{ uri: animatedFavicon.url }}
                style={StyleSheet.absoluteFill}
                resizeMode="contain"
                onLoad={() => setReadyFaviconUrl(animatedFavicon.url)}
                onError={() => {
                  setReadyFaviconUrl(null);
                  animatedFavicon.onError();
                }}
              />
            </View>
          </Animated.View>
        ) : null}
        {canvasArtwork ? (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, immersiveCanvasAnimStyle]}
          >
            <CanvasArtworkView
              artwork={canvasArtwork}
              isPlaying={isPlaying && activeSubScreen === 'player'}
              onError={handleCanvasError}
              onReady={handleCanvasReady}
            />
          </Animated.View>
        ) : null}
        <View pointerEvents="none" style={styles.backgroundOverlay} />
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, immersiveScrimAnimStyle]}
        >
          <LinearGradient
            colors={[
              'rgba(0, 0, 0, 0.62)',
              'rgba(0, 0, 0, 0.12)',
              'rgba(0, 0, 0, 0.74)',
            ]}
            locations={[0, 0.45, 1]}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <View style={styles.content}>
          <View style={styles.header}>
            <View style={styles.dragHandle} />
            <View style={styles.headerRow}>
              <Pressable onPress={closePlayer} style={styles.closeButton}>
                <ChevronDown size={20} color={'#FFFFFF'} />
              </Pressable>
              <View style={styles.headerTextWrap}>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={styles.headerTitle}
                >
                  {remote ? remote.desktop.name : 'Playing ' + title}
                </Text>
                {subtitle !== '' && (
                  <Text
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={styles.headerSubtitle}
                  >
                    {subtitle}
                  </Text>
                )}
              </View>
              {!currentStation && (!remote || remoteTrack) && (
                <Pressable
                  onPress={() => {
                    if (activeSubScreen === 'lyrics') {
                      setActiveSubScreen('player');
                    } else {
                      setActiveSubScreen('lyrics');
                    }
                  }}
                  style={styles.closeButton}
                >
                  <MicVocal size={20} color={'#FFFFFF'} />
                </Pressable>
              )}
              {!remote && (
                <Pressable
                  onPress={() => {
                    if (currentSong) {
                      openSongMenu(currentSong);
                    } else if (currentStation) {
                      openStationMenu(currentStation);
                    }
                  }}
                  style={styles.closeButton}
                >
                  <EllipsisVertical size={20} color={'#FFFFFF'} />
                </Pressable>
              )}
            </View>
          </View>

          <View style={styles.artworkWrap}>
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                { alignItems: 'center', justifyContent: 'center' },
                artworkImageAnimStyle,
              ]}
            >
              {coverUrl || canvasArtwork ? (
                <View style={styles.artwork}>
                  {coverUrl ? (
                    <Image
                      source={{ uri: coverUrl }}
                      style={StyleSheet.absoluteFill}
                    />
                  ) : null}
                </View>
              ) : remote ? (
                <Monitor size={80} color="white" />
              ) : (
                <Text style={styles.fallbackArtworkText}>
                  No artwork available
                </Text>
              )}
            </Animated.View>
            {shouldMountLyrics && (
              <Animated.View
                style={[StyleSheet.absoluteFill, lyricsInlineAnimStyle]}
              >
                <LyricsScreen
                  isVisible={isLyricsVisible}
                  setActiveSubScreen={setActiveSubScreen}
                  styles={styles}
                  coverUrl={coverUrl}
                  title={title}
                  subtitle={subtitle}
                  navigation={navigation}
                  remoteTrack={remoteTrack}
                  currentTime={currentTime}
                  currentStationSong={currentStationSong}
                  currentSong={currentSong}
                  currentStation={currentStation}
                  seek={seek}
                  inline
                />
              </Animated.View>
            )}
          </View>

          <View style={styles.trackMetaRow}>
            {coverUrl ? (
              <Animated.Image
                source={{ uri: coverUrl }}
                style={[{ backgroundColor: '#00000020' }, miniArtworkAnimStyle]}
              />
            ) : null}
            <View style={styles.trackTextWrap}>
              <Text numberOfLines={1} style={styles.title}>
                {title}
              </Text>
              {subtitle !== '' && (
                <Text numberOfLines={1} style={styles.subtitle}>
                  {subtitle}
                </Text>
              )}
            </View>
            {!remote && (
              <TouchableScale
                style={styles.favoriteButton}
                onPress={() => {
                  if (currentSong) {
                    if (isStarred(currentSong.id, 'song')) {
                      unstar({ id: currentSong.id });
                    } else {
                      star({ id: currentSong.id });
                    }
                  }
                  if (currentStation) {
                    toggleFavourite(currentStation);
                  }
                }}
              >
                <Heart
                  size={24}
                  color={
                    (
                      currentSong
                        ? isStarred(currentSong?.id ?? '', 'song')
                        : currentStation && isFavourite(currentStation?.id)
                    )
                      ? '#ef4444'
                      : '#FFFFFF'
                  }
                  fill={
                    (
                      currentSong
                        ? isStarred(currentSong?.id ?? '', 'song')
                        : currentStation && isFavourite(currentStation?.id)
                    )
                      ? '#ef4444'
                      : 'transparent'
                  }
                />
              </TouchableScale>
            )}
            {currentStation && (
              <TouchableScale
                onPress={isPlaying ? pause : resume}
                style={[
                  styles.playButton,
                  { width: 52, height: 52, marginLeft: 12 },
                ]}
              >
                {isPlaying ? (
                  <Pause
                    size={34}
                    color={'#000000'}
                    fill={'#000000'}
                    strokeWidth={0.1}
                  />
                ) : (
                  <Play
                    size={34}
                    color={'#000000'}
                    fill={'#000000'}
                    strokeWidth={0.1}
                  />
                )}
              </TouchableScale>
            )}
          </View>
          {!canControl && (
            <Text style={styles.subtitle}>
              {remote?.desktop.guest ? 'Guest access' : 'Casting from desktop'}
            </Text>
          )}
          {transcodingError && currentSong && (
            <View
              style={{
                marginBottom: 8,
                paddingHorizontal: 12,
                paddingVertical: 10,
                borderRadius: 10,
                backgroundColor: 'rgba(255,255,255,0.12)',
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#FFFFFF', fontSize: 12 }}>
                  {transcodingError}
                </Text>
              </View>
              {transcodingRetryAvailable && (
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => retryCurrentTrackOriginal()}
                  style={{
                    minHeight: 44,
                    justifyContent: 'center',
                    paddingHorizontal: 10,
                    borderRadius: 8,
                    backgroundColor: 'rgba(255,255,255,0.18)',
                  }}
                >
                  <Text
                    style={{
                      color: '#FFFFFF',
                      fontSize: 12,
                      fontWeight: '600',
                    }}
                  >
                    Play Original
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}
          {currentSong ? (
            <>
              <View
                onLayout={event =>
                  setProgressBarWidth(event.nativeEvent.layout.width)
                }
                onStartShouldSetResponder={() => isSeekable}
                onResponderGrant={event => {
                  setIsDraggingSeek(true);
                  updateSeekPreview(event);
                }}
                onResponderMove={updateSeekPreview}
                onResponderRelease={commitSeek}
                onResponderTerminate={commitSeek}
                style={[styles.progressTapArea, !isSeekable && styles.disabled]}
              >
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${visualProgress * 100}%` },
                    ]}
                  />
                </View>
              </View>

              <View style={styles.timeRow}>
                <Text style={styles.timeText}>{formatTime(currentTime)}</Text>
                <Text style={styles.timeText}>{formatTime(duration)}</Text>
              </View>
            </>
          ) : null}

          {canControl && (remote || currentSong) && (
            <View style={styles.controlsRow}>
              {!remote && (
                <TouchableScale
                  onPress={toggleShuffle}
                  style={[
                    styles.iconButton,
                    shuffle ? styles.bottomRowButtonActive : {},
                  ]}
                >
                  <Shuffle size={22} color={shuffle ? '#FFFFFF' : '#b3b3b3'} />
                </TouchableScale>
              )}

              <TouchableScale onPress={playPrevious} style={styles.iconButton}>
                <SkipBack size={26} color={'#FFFFFF'} />
              </TouchableScale>

              <TouchableScale
                onPress={isPlaying ? pause : resume}
                style={styles.playButton}
              >
                {isPlaying ? (
                  <Pause
                    size={34}
                    color={'#000000'}
                    fill={'#000000'}
                    strokeWidth={0.1}
                  />
                ) : (
                  <Play
                    size={34}
                    color={'#000000'}
                    fill={'#000000'}
                    strokeWidth={0.1}
                  />
                )}
              </TouchableScale>

              <TouchableScale onPress={playNext} style={styles.iconButton}>
                <SkipForward size={26} color={'#FFFFFF'} />
              </TouchableScale>

              {!remote && (
                <TouchableScale
                  onPress={handleRepeatPress}
                  style={[
                    styles.iconButton,
                    repeat === 'queue' || repeat === 'track'
                      ? styles.bottomRowButtonActive
                      : {},
                  ]}
                >
                  {repeat === 'track' ? (
                    <Repeat1 size={22} color={repeatColor} />
                  ) : (
                    <Repeat size={22} color={repeatColor} />
                  )}
                </TouchableScale>
              )}
            </View>
          )}
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: 4,
              gap: 12,
              minWidth: 0,
            }}
          >
            <TouchableOpacity
              onPress={() => setActiveSubScreen('cast')}
              style={{
                flex: 1,
                minWidth: 0,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                height: 44,
                paddingHorizontal: 6,
                overflow: 'hidden',
              }}
            >
              {remote ? (
                <>
                  <Monitor color="white" size={20} />
                  <Text numberOfLines={1} style={styles.subtitle}>
                    {remote.state.device || 'Devices'}
                  </Text>
                </>
              ) : connectedCastDevice ? (
                <>
                  <Cast size={20} color={'#FFFFFF'} />
                  <Text
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={{
                      color: '#FFFFFF',
                      fontSize: 16,
                      fontWeight: '500',
                      flexShrink: 1,
                      minWidth: 0,
                    }}
                  >
                    {connectedCastDevice.name}
                  </Text>
                </>
              ) : activeBtDevice ? (
                <>
                  <Bluetooth size={20} color={'#FFFFFF'} />
                  <Text
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={{
                      color: '#FFFFFF',
                      fontSize: 16,
                      fontWeight: '500',
                      flexShrink: 1,
                      minWidth: 0,
                    }}
                  >
                    {activeBtDevice.name}
                  </Text>
                </>
              ) : (
                <>
                  <Smartphone size={20} color={'#FFFFFF'} />
                  <Text
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={{
                      color: '#FFFFFF',
                      fontSize: 16,
                      fontWeight: '500',
                      flexShrink: 1,
                      minWidth: 0,
                    }}
                  >
                    This phone
                  </Text>
                </>
              )}
              {currentSong ? (
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={[
                    styles.qualityText,
                    isCdQuality && styles.qualityTextCD,
                    isLosslessQuality && styles.qualityTextLossless,
                  ]}
                >
                  {isCodecSynced || usbDirect ? 'Direct • ' : ''}
                  {songQuality}
                </Text>
              ) : (
                // `bitrate > 0` alone keeps React from rendering the number 0
                // as a text child of the row when a station reports no bitrate.
                currentStation &&
                currentStation.bitrate > 0 && (
                  <Text
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={[
                      styles.qualityText,
                      isCdQuality && styles.qualityTextCD,
                      isLosslessQuality && styles.qualityTextLossless,
                    ]}
                  >
                    {currentStation.codec.toUpperCase()}
                    {' • '}
                    {currentStation.bitrate}KBPS
                  </Text>
                )
              )}
            </TouchableOpacity>

            <Pressable
              onPress={() => {
                if (activeSubScreen === 'queue') {
                  setActiveSubScreen('player');
                } else {
                  setActiveSubScreen('queue');
                }
              }}
              style={styles.bottomRowButton}
            >
              {currentSong || (remote && remote.state.queue.length > 0) ? (
                <ListMusic size={20} color="#FFFFFF" />
              ) : (
                <History size={20} color="#FFFFFF" />
              )}
            </Pressable>
          </View>

          {shouldMountCast && (
            <CastScreen
              isVisible={isCastVisible}
              styles={styles}
              coverUrl={coverUrl}
              scrollGesture={castScrollGesture}
            />
          )}
          {shouldMountQueue &&
            (remote || (queue.length > 0 && currentSong)) && (
              <Animated.View
                style={[
                  styles.lyricsScreen,
                  isQueueVisible && styles.lyricsScreenOpen,
                  {
                    transitionProperty: ['opacity', 'transform'],
                    transitionDuration: '200ms',
                    transitionTimingFunction: 'ease-in-out',
                  },
                ]}
              >
                <QueueScreen
                  coverUrl={coverUrl}
                  queueScrollGesture={queueScrollGesture}
                  navigation={navigation}
                />
              </Animated.View>
            )}
          {shouldMountQueue && currentStation && !currentSong && (
            <Animated.View
              style={[
                styles.lyricsScreen,
                isQueueVisible && styles.lyricsScreenOpen,
                {
                  transitionProperty: ['opacity', 'transform'],
                  transitionDuration: '200ms',
                  transitionTimingFunction: 'ease-in-out',
                },
              ]}
            >
              <BlurredArtworkBackground uri={coverUrl} />
              <View
                pointerEvents="none"
                style={styles.backgroundOverlaySecondary}
              />
              {stationPlayHistory.length ? (
                <>
                  <GestureDetector gesture={historyScrollGesture}>
                    <ScrollView
                      style={{
                        gap: 12,
                        height: '100%',
                        flex: 1,
                      }}
                    >
                      <Text
                        style={{
                          color: '#FFFFFF',
                          fontSize: 20,
                          fontWeight: '500',
                          paddingHorizontal: 16,
                          paddingBottom: 8,
                        }}
                      >
                        History
                      </Text>
                      {stationPlayHistory.map((item, i) => (
                        <HistoryItem
                          key={`${item.type}-${i}`}
                          item={item}
                          active={stationPlayHistory.length - 1 === i}
                          station={currentStation}
                        />
                      ))}
                    </ScrollView>
                  </GestureDetector>
                </>
              ) : (
                <View style={styles.lyricsCenterState}>
                  <Text style={styles.lyricsStateText}>
                    No play history available for this station.
                  </Text>
                </View>
              )}
            </Animated.View>
          )}
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

export default NowPlayingScreen;
