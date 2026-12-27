import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Text from '../components/text';
import { useAppTheme } from '../contexts/theme-context';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Clock3,
  EllipsisVertical,
  Heart,
  HeartMinus,
  List,
  ListMusic,
  ListStart,
  Play,
  Search,
  User2,
  X,
} from 'lucide-react-native';
import subsonicService from '../utils/subsonic';
import {
  AUDIO_QUALITY_COLORS,
  getAudioQualityTier,
} from '../utils/audio-quality';
import {
  SubsonicAlbum,
  SubsonicArtist,
  SubsonicSearchResult,
  SubsonicSong,
} from '../types/subsonic';
import { useAudioPlayer } from '../contexts/audio-player-context';
import { useNavigation } from '@react-navigation/native';
import { Station } from 'radio-browser-api';
import { useSubsonic } from '../contexts/subsonic-context';
import CommonAdvancedNavigator from '../components/common-advanced-navigator';
import GenreScreen from './genre';
import TouchableScale from '../components/touchable-scale';
import { useLibrary } from '../contexts/library-context';
import { usePlaylists } from '../contexts/playlists-context';
import { useFlyout } from '../components/flyout-menu';
import { useCarHomeSlots } from '../contexts/carhome-slots-context';
import { formatTags } from '../utils/format';
import { useFavourites } from '../contexts/favourites-context';
import { useCurations } from '../contexts/curations-context';
import { getItem, setItem, STORES } from '../utils/storage';
import { useGenreImages } from '../hooks/useGenreImages';
import radioApi from '../utils/radio-api';

const SEARCH_HISTORY_KEY = 'search-history';
const MAX_SEARCH_HISTORY = 8;
const MIN_SEARCH_LENGTH = 3;

const GENRE_FALLBACK_COLORS = [
  '#3B2F5C',
  '#2F4A5C',
  '#5C2F3F',
  '#3F5C2F',
  '#5C4A2F',
  '#2F3F5C',
  '#5C2F5A',
  '#2F5C4A',
];

function getGenreFallbackColor(genre: string): string {
  let hash = 0;
  for (let i = 0; i < genre.length; i++) {
    hash = (hash * 31 + genre.charCodeAt(i)) | 0;
  }
  return GENRE_FALLBACK_COLORS[Math.abs(hash) % GENRE_FALLBACK_COLORS.length];
}

function loadSearchHistory(): string[] {
  try {
    const stored = getItem<string[]>(STORES.HISTORY, SEARCH_HISTORY_KEY);
    if (!Array.isArray(stored)) return [];

    const seen = new Set<string>();
    return stored
      .filter(
        (term): term is string =>
          typeof term === 'string' && term.trim().length > 0,
      )
      .map(term => term.trim())
      .filter(term => {
        const key = term.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, MAX_SEARCH_HISTORY);
  } catch {
    return [];
  }
}

function useSearchScreenInternal() {
  const {
    theme: { colors },
  } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { loggedIn, subsonicEnabled } = useSubsonic();
  const [isLoading, setIsLoading] = useState(false);
  const [genres, setGenres] = useState<string[]>([]);
  const genreImages = useGenreImages(genres);
  const { playSong, play, queueNext, currentSongId } = useAudioPlayer();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHistory, setSearchHistory] =
    useState<string[]>(loadSearchHistory);
  const navigation = useNavigation();

  useEffect(() => {
    try {
      setItem(STORES.HISTORY, SEARCH_HISTORY_KEY, searchHistory);
    } catch (error) {
      console.error('Failed to save search history:', error);
    }
  }, [searchHistory]);

  const rememberSearch = useCallback(
    (query: string = searchQuery) => {
      const term = query.trim();
      if (term.length < MIN_SEARCH_LENGTH) return;

      setSearchHistory(previous =>
        [
          term,
          ...previous.filter(item => item.toLowerCase() !== term.toLowerCase()),
        ].slice(0, MAX_SEARCH_HISTORY),
      );
    },
    [searchQuery],
  );

  const clearSearchHistory = useCallback(() => {
    setSearchHistory([]);
  }, []);
  const [subsonicResults, setSubsonicResults] =
    useState<SubsonicSearchResult | null>(null);
  const [stationResults, setStationResults] = useState<Station[]>([]);
  const { isStarred, star, unstar } = useLibrary();
  const { addSongToPlaylist, playlists } = usePlaylists();
  const { openFlyout } = useFlyout();
  const { openSaveToSlotMenu } = useCarHomeSlots();
  const { isFavourite, toggleFavourite } = useFavourites();
  const { collections, addStationToCollection } = useCurations();

  const performSearch = useCallback(
    async (query: string) => {
      if (!query.trim() || query.trim().length < MIN_SEARCH_LENGTH) return;

      setIsLoading(true);

      try {
        const promises: Promise<any>[] = [
          radioApi.searchStations({ name: query }).catch(() => [])
        ];

        if (loggedIn && subsonicEnabled) {
          promises.push(subsonicService.search({ query, size: 20 }));
        }

        const [stations, subsonic] = await Promise.all(promises);

        setStationResults(stations || []);
        if (subsonic?.success) {
          setSubsonicResults(subsonic.data);
        } else {
          setSubsonicResults(null);
        }
      } catch (error) {
        console.error('Search failed:', error);
      } finally {
        setIsLoading(false);
      }
    },
    [loggedIn, subsonicEnabled],
  );

  useEffect(() => {
    if (searchQuery) {
      performSearch(searchQuery);
    }
  }, [performSearch, searchQuery]);

  useEffect(() => {
    if (subsonicEnabled && loggedIn) {
      subsonicService.getGenres().then(result => {
        if (result.success && result.data && Array.isArray(result.data)) {
          setGenres(result.data.map(g => g.value));
        }
      });
    }
  }, []);

  type SearchResultItem =
    | { type: 'album'; data: SubsonicAlbum }
    | { type: 'artist'; data: SubsonicArtist }
    | { type: 'song'; data: SubsonicSong }
    | { type: 'station'; data: Station };
  function buildResultsList(
    subsonicSearchResults: SubsonicSearchResult | null,
    stations: Station[],
  ): SearchResultItem[] {
    const items: SearchResultItem[] = [];

    if (subsonicSearchResults) {
      if (
        subsonicSearchResults.artist &&
        subsonicSearchResults.artist.length > 0
      ) {
        subsonicSearchResults.artist.forEach(a =>
          items.push({ type: 'artist', data: a }),
        );
      }
      if (
        subsonicSearchResults.album &&
        subsonicSearchResults.album.length > 0
      ) {
        subsonicSearchResults.album.forEach(a =>
          items.push({ type: 'album', data: a }),
        );
      }
      if (subsonicSearchResults.song && subsonicSearchResults.song.length > 0) {
        subsonicSearchResults.song.forEach(s =>
          items.push({ type: 'song', data: s }),
        );
      }
    }

    if (stations.length > 0) {
      stations.forEach(s => items.push({ type: 'station', data: s }));
    }

    return items;
  }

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
      rememberSearch();
      const songIsStarred = isStarred(song.id, 'song');
      const coverUrl = subsonicService.getCoverArtUrl(song.coverArt);

      openFlyout({
        title: song.title,
        subtitle: song.album,
        coverUrl: coverUrl || undefined,
        actions: [
          {
            id: `play-${song.id}`,
            label: 'Play now',
            onPress: () => playSong([song], index),
            icon: Play,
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
            icon: User2,
          },
          {
            id: `next-${song.id}`,
            label: 'Play next',
            onPress: () => queueNext(song),
            icon: ListStart,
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
            icon: songIsStarred ? HeartMinus : Heart,
          },
          {
            id: `playlist-${song.id}`,
            label: 'Add to playlist',
            onPress: () => openAddToPlaylistMenu(song),
            icon: ListMusic,
          },
        ],
      });
    },
    [
      isStarred,
      navigation,
      openAddToPlaylistMenu,
      openFlyout,
      playSong,
      queueNext,
      rememberSearch,
      star,
      unstar,
    ],
  );

  const playAlbum = useCallback(
    async (album: SubsonicAlbum) => {
      try {
        const albumDetails = await subsonicService.getAlbum(album.id);
        const songs =
          (albumDetails.data as { song?: SubsonicSong[] } | undefined)?.song ??
          [];
        if (songs?.length) {
          playSong(songs, 0);
        }
      } catch (error) {
        console.warn('Failed to play album from card', error);
      }
    },
    [playSong],
  );

  const queueAlbumNext = useCallback(
    async (album: SubsonicAlbum) => {
      const result = await subsonicService.getAlbum(album.id);
      if (!result.success || !result.data) {
        throw new Error(result.error || 'Failed to load album tracks');
      }

      const songs = (result.data as { song?: SubsonicSong[] }).song ?? [];
      if (!songs.length) {
        throw new Error('No tracks available in this album');
      }

      const orderedSongs = [...songs].reverse();
      orderedSongs.forEach(song => queueNext(song));
    },
    [queueNext],
  );

  const openAlbumMenu = useCallback(
    (album: SubsonicAlbum) => {
      rememberSearch();
      const albumIsStarred = isStarred(album.id, 'album');

      openFlyout({
        title: album.name,
        subtitle: album.artist,
        coverUrl: subsonicService.getCoverArtUrl(album.id) || undefined,
        actions: [
          {
            id: `play-${album.id}`,
            label: 'Play album',
            onPress: async () => {
              try {
                await playAlbum(album);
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
                await queueAlbumNext(album);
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
      isStarred,
      navigation,
      openFlyout,
      openSaveToSlotMenu,
      playAlbum,
      queueAlbumNext,
      rememberSearch,
      star,
      unstar,
    ],
  );

  const openAddToCurationMenu = useCallback(
    (station: Station) => {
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
    },
    [addStationToCollection, collections, openFlyout],
  );

  const openStationMenu = useCallback(
    (station: Station) => {
      rememberSearch();
      const songIsStarred = isFavourite(station.id);

      openFlyout({
        title: station.name,
        subtitle: formatTags(station.tags),
        coverUrl: station.favicon || undefined,
        actions: [
          {
            id: `play-${station.id}`,
            label: 'Play',
            onPress: () => play(station),
            icon: Play,
          },
          {
            id: `fav-${station.id}`,
            label: songIsStarred
              ? 'Remove from favourites'
              : 'Add to favourites',
            onPress: async () => {
              toggleFavourite(station);
            },
            icon: songIsStarred ? HeartMinus : Heart,
          },
          {
            id: `playlist-${station.id}`,
            label: 'Add to curation',
            onPress: () => openAddToCurationMenu(station),
            icon: ListMusic,
          },
          {
            id: `slot-${station.id}`,
            label: 'Save to speed dial',
            onPress: () => openSaveToSlotMenu({ type: 'station', station }),
            icon: List,
          },
        ],
      });
    },
    [
      isFavourite,
      openAddToCurationMenu,
      openFlyout,
      openSaveToSlotMenu,
      play,
      rememberSearch,
      toggleFavourite,
    ],
  );

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          paddingTop: insets.top + 4,
          paddingBottom: insets.bottom + 64,
          paddingHorizontal: 16,
          gap: 16,
        },
        title: {
          fontSize: 12,
          fontWeight: '500',
          color: colors.text,
          opacity: 0.5,
          textTransform: 'uppercase',
        },
        inputWrapper: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          justifyContent: 'space-between',
          position: 'relative',
        },
        input: {
          borderWidth: 1,
          borderColor: colors.line,
          color: colors.text,
          paddingHorizontal: 12,
          paddingVertical: 12,
          flex: 1,
          paddingLeft: 50,
          paddingRight: 44,
        },
        clearInputButton: {
          position: 'absolute',
          right: 12,
          top: 0,
          bottom: 0,
          justifyContent: 'center',
          alignItems: 'center',
        },
        historyHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        },
        historyChips: {
          flexDirection: 'row',
          gap: 8,
          paddingRight: 16,
        },
        historyChip: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: 999,
          backgroundColor: colors.secondLayerThin,
          maxWidth: 260,
        },
        historyChipText: {
          color: colors.text,
          fontSize: 13,
          flexShrink: 1,
        },
        clearHistoryText: {
          color: colors.primary,
          fontSize: 12,
          fontWeight: '600',
        },
        genreCardWrapper: {
          flex: 1,
          marginRight: 6,
        },
        genreCard: {
          minHeight: 112,
          overflow: 'hidden',
          justifyContent: 'flex-end',
          padding: 12,
        },
        genreImage: StyleSheet.absoluteFill,
        genreOverlay: StyleSheet.absoluteFill,
        genreName: {
          color: '#fff',
          fontSize: 15,
          fontWeight: '600',
          textShadowColor: 'rgba(0,0,0,0.35)',
          textShadowOffset: { width: 0, height: 1 },
          textShadowRadius: 4,
        },
        genreListFooter: {
          alignItems: 'center',
          paddingTop: 12,
          paddingBottom: 24,
        },
        genreListFooterText: {
          color: colors.textMuted,
          fontSize: 12,
          lineHeight: 16,
        },
        searchItem: {
          borderRadius: 12,
          padding: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          minWidth: 0,
          flex: 1,
        },
        coverArt: {
          width: 52,
          height: 52,
          borderRadius: 2,
        },
      }),
    [colors, insets],
  );
  const renderItem2 = useCallback(
    ({ item }: { item: string }) => {
      const image = genreImages[item];
      const fallbackColor = getGenreFallbackColor(item);

      return (
        <TouchableScale
          accessibilityRole="button"
          accessibilityLabel={`Open ${item} genre`}
          onPress={() => {
            navigation.navigate(
              ...([
                'Genre',
                {
                  genre: item,
                },
              ] as never),
            );
          }}
          style={styles.genreCardWrapper}
        >
          <View style={[styles.genreCard, { backgroundColor: fallbackColor }]}>
            {image && (
              <Image
                source={{ uri: image.url }}
                style={styles.genreImage}
                resizeMode="cover"
                pointerEvents="none"
              />
            )}
            <LinearGradient
              colors={['rgba(0,0,0,0.05)', 'rgba(0,0,0,0.82)']}
              style={styles.genreOverlay}
              pointerEvents="none"
            />
            <Text style={styles.genreName} numberOfLines={2}>
              {item}
            </Text>
          </View>
        </TouchableScale>
      );
    },
    [
      genreImages,
      navigation,
      styles.genreCard,
      styles.genreCardWrapper,
      styles.genreImage,
      styles.genreName,
      styles.genreOverlay,
    ],
  );

  const renderItem = useCallback(
    ({ item }: { item: SearchResultItem; index: number }) => {
      switch (item.type) {
        case 'album':
          return (
            <Pressable
              onLongPress={() => openAlbumMenu(item.data)}
              onPress={() => {
                rememberSearch();
                navigation.navigate(
                  ...([
                    'Album',
                    {
                      album: item.data,
                      pageTitle: item.data.name,
                    },
                  ] as never),
                );
              }}
              android_ripple={{
                color: colors.secondLayerThin,
                borderless: false,
              }}
              style={styles.searchItem}
            >
              <Image
                src={
                  subsonicService.getCoverArtUrl(item.data.id, 64) || undefined
                }
                style={[
                  styles.coverArt,
                  { backgroundColor: colors.secondLayerThin },
                ]}
              />
              <View
                style={{
                  flexDirection: 'column',
                  gap: 4,
                  minWidth: 0,
                  flex: 1,
                }}
              >
                <Text
                  numberOfLines={2}
                  style={{
                    color: colors.text,
                    fontSize: 15,
                    minWidth: 0,
                    width: '100%',
                  }}
                >
                  {item.data.name}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  Album by {item.data.artists.map(a => a.name).join(', ')}
                </Text>
              </View>
              <Pressable
                android_ripple={{
                  color: colors.secondLayerThin,
                  radius: 20,
                  borderless: false,
                }}
                style={{ padding: 4, borderRadius: 32, overflow: 'hidden' }}
                onPress={() => openAlbumMenu(item.data)}
              >
                <EllipsisVertical size={20} color={colors.textMuted} />
              </Pressable>
            </Pressable>
          );
        case 'artist':
          return (
            <Pressable
              onPress={() => {
                rememberSearch();
                navigation.navigate(
                  ...([
                    'ArtistDetail',
                    {
                      artist: item.data,
                      pageTitle: item.data.name,
                    },
                  ] as never),
                );
              }}
              android_ripple={{
                color: colors.secondLayerThinActive,
                borderless: false,
              }}
              style={styles.searchItem}
            >
              <Image
                src={
                  subsonicService.getCoverArtUrl(item.data.id, 64) || undefined
                }
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 64,
                  backgroundColor: colors.secondLayerThin,
                }}
              />
              <View style={{ flexDirection: 'column', gap: 4 }}>
                <Text
                  style={{
                    color: colors.text,
                    fontSize: 15,
                  }}
                >
                  {item.data.name}
                </Text>
              </View>
            </Pressable>
          );
        case 'song': {
          const isActive = currentSongId === item.data.id;
          const qualityTier = isActive ? getAudioQualityTier(item.data) : null;
          return (
            <Pressable
              onLongPress={() => openSongMenu(item.data, 0)}
              onPress={() => {
                rememberSearch();
                playSong([item.data], 0);
              }}
              android_ripple={{
                color: colors.secondLayerThinActive,
                borderless: false,
              }}
              style={styles.searchItem}
            >
              <Image
                src={
                  subsonicService.getCoverArtUrl(item.data.id, 64) || undefined
                }
                style={[
                  styles.coverArt,
                  { backgroundColor: colors.secondLayerThin },
                ]}
              />
              <View style={{ flexDirection: 'column', gap: 4 }}>
                <Text
                  style={{
                    color: qualityTier
                      ? AUDIO_QUALITY_COLORS[qualityTier]
                      : isActive
                        ? colors.primary
                        : colors.text,
                    fontSize: 15,
                  }}
                >
                  {item.data.title}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  Track by {item.data.artists.map(a => a.name).join(', ')}
                </Text>
              </View>
            </Pressable>
          );
        }
        case 'station':
          return (
            <Pressable
              onPress={() => {
                rememberSearch();
                play(item.data);
              }}
              onLongPress={() => openStationMenu(item.data)}
              android_ripple={{
                color: colors.secondLayerThinActive,
                borderless: false,
              }}
              style={styles.searchItem}
            >
              <Image
                source={{ uri: item.data.favicon || undefined }}
                style={[
                  styles.coverArt,
                  { backgroundColor: colors.secondLayerThin },
                ]}
              />
              <View
                style={{
                  flexDirection: 'column',
                  gap: 4,
                  flex: 1,
                  minWidth: 0,
                }}
              >
                <Text
                  style={{
                    color: colors.text,
                    fontWeight: 'semibold',
                    fontSize: 16,
                    overflow: 'hidden',
                    minWidth: 0,
                  }}
                  numberOfLines={2}
                >
                  {item.data.name}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {item.data.country}
                </Text>
              </View>
            </Pressable>
          );
      }
    },
    [
      colors.secondLayerThin,
      colors.secondLayerThinActive,
      colors.text,
      colors.textMuted,
      currentSongId,
      navigation,
      openAlbumMenu,
      openSongMenu,
      openStationMenu,
      play,
      playSong,
      rememberSearch,
      styles.coverArt,
      styles.searchItem,
    ],
  );
  return (
    <View style={styles.container}>
      <View style={styles.inputWrapper}>
        <Search
          size={20}
          color={colors.textMuted}
          style={{ position: 'absolute', left: 16 }}
        />
        <TextInput
          style={styles.input}
          placeholder="Search..."
          placeholderTextColor={colors.textMuted}
          value={searchQuery}
          cursorColor={colors.text}
          onChangeText={setSearchQuery}
          onSubmitEditing={() => rememberSearch()}
          returnKeyType="search"
        />
        {searchQuery.length > 0 && (
          <Pressable
            onPress={() => setSearchQuery('')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            style={styles.clearInputButton}
          >
            <X size={18} color={colors.textMuted} />
          </Pressable>
        )}
      </View>
      {!searchQuery ? (
        <>
          {searchHistory.length > 0 && (
            <View style={{ gap: 8 }}>
              <View style={styles.historyHeader}>
                <Text style={styles.title}>Recent searches</Text>
                <Pressable
                  onPress={clearSearchHistory}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search history"
                >
                  <Text style={styles.clearHistoryText}>Clear</Text>
                </Pressable>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.historyChips}
              >
                {searchHistory.map(term => (
                  <TouchableScale
                    key={term}
                    onPress={() => {
                      rememberSearch(term);
                      setSearchQuery(term);
                    }}
                    style={styles.historyChip}
                  >
                    <Clock3 size={14} color={colors.textMuted} />
                    <Text numberOfLines={1} style={styles.historyChipText}>
                      {term}
                    </Text>
                  </TouchableScale>
                ))}
              </ScrollView>
            </View>
          )}
          {subsonicEnabled && loggedIn && (
            <Text style={styles.title}>Genres</Text>
          )}
          <FlatList
            data={genres}
            keyExtractor={(item, i) => item + i}
            numColumns={2}
            style={{ flex: 1 }}
            contentContainerStyle={{ gap: 8 }}
            renderItem={renderItem2}
            columnWrapperStyle={{ justifyContent: 'space-between' }}
            ListFooterComponent={
              genres.length > 0 ? (
                <Pressable
                  onPress={() =>
                    Linking.openURL('https://pixabay.com/').catch(() => {})
                  }
                  accessibilityRole="link"
                  accessibilityLabel="Genre artwork from Pixabay"
                  accessibilityHint="Opens Pixabay"
                  style={styles.genreListFooter}
                >
                  <Text style={styles.genreListFooterText}>
                    Genre artwork from Pixabay
                  </Text>
                </Pressable>
              ) : undefined
            }
          />
        </>
      ) : (
        <FlatList
          refreshing={isLoading}
          style={{ flex: 1, marginHorizontal: -12 }}
          contentContainerStyle={{ paddingBottom: 160 }}
          data={buildResultsList(subsonicResults, stationResults)}
          renderItem={renderItem}
        />
      )}
    </View>
  );
}

function SearchScreen() {
  return (
    <CommonAdvancedNavigator
      screens={[
        {
          name: 'SearchInner',
          component: useSearchScreenInternal,
        },
        {
          name: 'Genre',
          component: GenreScreen,
          initialParams: {
            genre: 'Anime',
          },
        },
      ]}
    />
  );
}

export default SearchScreen;
