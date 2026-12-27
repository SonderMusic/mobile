import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import NetInfo, { useNetInfo } from '@react-native-community/netinfo';
import Text from '../components/text';
import { SubsonicAlbum } from '../types/subsonic';
import subsonicService from '../utils/subsonic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSubsonic } from '../contexts/subsonic-context';
import { AlbumCarousel } from '../components/album-carousel';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppSetup } from '../contexts/app-setup-context';
import { connect, disconnect, useRemote } from '../stores/sonder-remote';
import { MonitorSmartphone, Smartphone, Monitor, Check, Plus, Cog, Car, WifiOff, ChevronDown, LogOut } from 'lucide-react-native';
import CommonStackNavigator from '../components/common-stack-navigator';
import { useAppTheme } from '../contexts/theme-context';
import { useHistory } from '../contexts/history-context';
import { Station } from 'radio-browser-api';
import { FeaturedAlbum } from '../components/featured-album';
import { getGreeting } from '../utils/greeting';
import { StationCarousel } from '../components/station-carousel';
import { FeaturedStation } from '../components/featured-station';
import { HomeStackParamList } from '../types';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFlyout } from '../components/flyout-menu';
import TouchableScale from '../components/touchable-scale';
import { Alert } from '../components/custom-alert-api';
import radioApi from '../utils/radio-api';

type ExtendedAlbum = SubsonicAlbum & { title: string };

function HomeScreenInternal({
  navigation,
}: NativeStackScreenProps<HomeStackParamList, 'HomeMain'>) {
  const { subsonicEnabled, loggedIn } = useSubsonic();
  const insets = useSafeAreaInsets();
  const {
    theme: { colors },
    resolvedTheme: currentTheme,
  } = useAppTheme();
  const { selectedCountry } = useAppSetup();
  const { getRecentStations } = useHistory();
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const { isConnected, isInternetReachable } = useNetInfo();
  const offline = isConnected === false || isInternetReachable === false;
  const [retrying, setRetrying] = useState(false);
  const retryInFlight = useRef(false);
  const { openFlyout } = useFlyout();
  const [userAvatar, setUserAvatar] = useState<string | null>(null);

  const activeDesktop = useRemote(s => s.session?.desktop);
  const desktops = useRemote(s => s.desktops);
  const connecting = useRemote(s => s.connecting);
  const openRemote = () => openFlyout({
    title: 'Connect to',
    subtitle: activeDesktop?.name ?? 'This phone',
    actions: [
      {
        id: 'phone', label: 'This phone',
        icon: activeDesktop ? Smartphone : Check,
        onPress: disconnect,
      },
      ...desktops.map(desktop => ({
        id: desktop.origin,
        label: desktop.name + (desktop.guest ? ' · Guest' : ''),
        icon: desktop === activeDesktop ? Check : Monitor,
        onPress: () => { if (desktop !== activeDesktop) connect(desktop); },
      })),
      {
        id: 'pair', label: 'Pair a desktop', icon: Plus,
        onPress: () => navigation.getParent()?.getParent()?.navigate('Settings', {screen: 'Remote', initial: false}),
      },
    ],
  });

  const openUserFlyout = useCallback(() => {
    openFlyout({
      coverUrl: subsonicService.getAvatar() || undefined,
      title: subsonicService.username || 'Guest',
      subtitle: subsonicEnabled ? 'Subsonic User' : 'Not Connected',
      actions: [
        {
          label: 'Settings',
          id: 'open-settings',
          icon: Cog,
          onPress: () => {
            navigation.getParent()?.getParent()?.navigate('Settings');
          },
        },
        ...(subsonicEnabled && loggedIn
          ? [
              {
                label: 'Logout',
                id: 'logout',
                destructive: true,
                icon: LogOut,
                onPress: async () => {
                  Alert.alert('Logout', 'Are you sure you want to logout?', [
                    {
                      text: 'Cancel',
                      style: 'cancel',
                    },
                    {
                      text: 'Logout',
                      style: 'destructive',
                      onPress: async () => {
                        await subsonicService.clearCredentials();
                      },
                    },
                  ]);
                },
              },
            ]
          : []),
      ],
    });
  }, [navigation, openFlyout]);

  const retryConnection = useCallback(async () => {
    if (retryInFlight.current) return;
    retryInFlight.current = true;
    setRetrying(true);
    try {
      await NetInfo.refresh();
    } catch {
      // Keep the subscribed connectivity state and allow another attempt.
    } finally {
      retryInFlight.current = false;
      setRetrying(false);
    }
  }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setRefreshKey(key => key + 1);
    setTimeout(() => setRefreshing(false), 1500);
  }, []);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          flex: 1,
          backgroundColor: colors.background,
        },
        offlineContainer: {
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 24,
          paddingBottom: insets.bottom + 80,
          gap: 16,
        },
        offlineTitle: {
          color: colors.text,
          fontSize: 24,
          fontWeight: '600',
          textAlign: 'center',
        },
        offlineMessage: {
          color: colors.textMuted,
          textAlign: 'center',
        },
        retryButton: {
          minHeight: 48,
          paddingHorizontal: 24,
          paddingVertical: 12,
          borderRadius: 24,
          backgroundColor: colors.text,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
        },
        retryText: {
          color: colors.background,
          fontSize: 16,
          fontWeight: '600',
        },
        greeting: {
          color: colors.textMuted,
          fontSize: 12, // text-xs
          fontWeight: '600', // font-semibold
          letterSpacing: 1.2, // tracking-widest (0.1em × 12px)
          textTransform: 'uppercase',
          marginBottom: 4,
        },
        greeter: {
          color: colors.text,
          fontSize: 18,
          fontWeight: '700',
          flex: 1,
          flexShrink: 1,
          minWidth: 0,
          width: '50%',
        },
        container: {
          paddingBottom: insets.bottom + 160,
          paddingHorizontal: 20,
          gap: 24,
        },
        headerContainer: {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 10,
          paddingTop: insets.top + 4,
          paddingBottom: 16,
          paddingLeft: 16,
          paddingRight: 16,
          backgroundColor: colors.background,
        },
        headerRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          justifyContent: 'flex-end',
        },
        title: {
          fontSize: 32,
          fontWeight: '100',
          color: colors.text,
        },
        settingsButton: {
          padding: 8,
          borderRadius: 64,
          backgroundColor: colors.secondLayerThin,
          borderColor: colors.faint,
          borderWidth: 1,
        },
        carButton: {
          padding: 8,
          borderRadius: 64,
          backgroundColor: colors.secondLayerThin,
          borderColor: colors.faint,
          borderWidth: 1,
        },
        headerActions: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
        },
        nextButtonContainer: {
          overflow: 'hidden',
          borderRadius: 64,
          borderColor: '#97979F0A',
          borderWidth: 1,
          backgroundColor: 'rgba(34, 197, 94, 0.24)',
        },
        nextButton: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingVertical: 12,
          paddingHorizontal: 24,
          justifyContent: 'center',
        },
        nextButtonText: {
          color: '#FFFFFF',
          fontSize: 16,
        },
        greetingWrapper: {
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          width: '100%',
          maxWidth: '100%',
          minWidth: 0,
          position: 'absolute',
          top: insets.top,
          left: 16,
          right: 16,
          zIndex: 1000,
        },
        mostPlayedGrid: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 8,
          justifyContent: 'space-between',
          marginHorizontal: -8,
        },
        mostPlayedItem: {
          width: '48.5%', // Ensures 2 columns with room for the 8px gap
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          borderWidth: 1,
          borderColor: colors.line,
          overflow: 'hidden',
        },
        mostPlayedCover: {
          aspectRatio: 1,
          overflow: 'hidden',
        },
        mostPlayedText: {
          color: colors.text,
          flex: 1,
          paddingRight: 8,
          fontSize: 14,
          fontWeight: '500',
        },
      }),
    [insets, colors, currentTheme],
  );

  const fetchMostPlayedAlbums = async (offset: number, size: number) => {
    const result = await subsonicService.getMostPlayed({
      offset: offset.toString(),
      size: size.toString(),
    });

    if (result.success && result.data) {
      return (result.data as { album: ExtendedAlbum[] }).album;
    }

    return [];
  };

  const fetchRandomAlbums = useCallback(
    async (size = 10): Promise<ExtendedAlbum[]> => {
      const result = await subsonicService.getRandomAlbums({
        size: size.toString(),
      });

      if (result.success && result.data) {
        return result.data as ExtendedAlbum[];
      }
      return [];
    },
    [],
  );

  const fetchNewlyAddedAlbums = async (offset: number, size: number) => {
    const result = await subsonicService.getNewlyAddedAlbums({
      offset: offset.toString(),
      size: size.toString(),
    });

    if (result.success && result.data) {
      return result.data as ExtendedAlbum[];
    }

    return [];
  };

  const recentlyPlayed = useMemo(
    () => getRecentStations(10),
    [getRecentStations],
  );

  const fetchRecentlyPlayed = useCallback(
    async (offset: number, limit: number): Promise<Station[]> => {
      // Return slice of recently played stations based on offset/limit
      return recentlyPlayed.slice(offset, offset + limit);
    },
    [recentlyPlayed],
  );

  // Fetch trending stations (ordered by recent clicks/trending)
  const fetchTrendingStations = useCallback(
    async (offset: number, limit: number) => {
      try {
        const res = await radioApi.searchStations({
          order: 'clickTrend',
          limit,
          offset,
          countryCode: selectedCountry || undefined,
        });
        return res;
      } catch (error) {
        console.error(error);
        return [];
      }
    },
    [],
  );

  // Fetch recently added/changed stations
  const fetchRecentlyAdded = useCallback(
    async (offset: number, limit: number) => {
      try {
        const res = await radioApi.searchStations({
          // @ts-ignore - expected
          order: 'changeTimestamp',
          limit,
          offset,
          countryCode: selectedCountry || undefined,
        });
        return res;
      } catch (error) {
        console.error(error);
        return [];
      }
    },
    [],
  );

  const fetchTopLocalStations = useCallback(
    async (offset: number, limit: number) => {
      try {
        const res = await radioApi.searchStations({
          order: 'clickCount',
          limit,
          offset,
          countryCode: selectedCountry || undefined,
        });
        return res;
      } catch (error) {
        console.error(error);
        return [];
      }
    },
    [selectedCountry],
  );

  const fetchTopMusicStations = useCallback(
    async (offset: number, limit: number) => {
      try {
        const res = await radioApi.searchStations({
          order: 'clickCount',
          limit,
          offset,
          countryCode: selectedCountry || undefined,
          tag: 'music',
        });
        return res;
      } catch (error) {
        console.error(error);
        return [];
      }
    },
    [selectedCountry],
  );

  const fetchLocalPopStations = useCallback(
    async (offset: number, limit: number) => {
      try {
        const res = await radioApi.searchStations({
          order: 'clickCount',
          limit,
          offset,
          countryCode: selectedCountry || undefined,
          tag: 'pop',
        });
        return res;
      } catch (error) {
        console.error(error);
        return [];
      }
    },
    [selectedCountry],
  );

  const fetchLocalNewsStations = useCallback(
    async (offset: number, limit: number) => {
      try {
        const res = await radioApi.searchStations({
          order: 'clickCount',
          limit,
          offset,
          countryCode: selectedCountry || undefined,
          tag: 'news',
        });
        return res;
      } catch (error) {
        console.error(error);
        return [];
      }
    },
    [selectedCountry],
  );

  const fetchTopRockStations = useCallback(
    async (offset: number, limit: number) => {
      try {
        const res = await radioApi.searchStations({
          order: 'clickCount',
          limit,
          offset,
          tag: 'rock',
          countryCode: selectedCountry || undefined,
        });
        return res;
      } catch (error) {
        console.error(error);
        return [];
      }
    },
    [selectedCountry],
  );

  const fetchTopSportsStations = useCallback(
    async (offset: number, limit: number) => {
      try {
        const res = await radioApi.searchStations({
          order: 'clickCount',
          limit,
          offset,
          tag: 'sports',
          countryCode: selectedCountry || undefined,
        });
        return res;
      } catch (error) {
        console.error(error);
        return [];
      }
    },
    [selectedCountry],
  );

  const [mostPlayedAlbums, setMostPlayedAlbums] = useState<ExtendedAlbum[]>([]);

  useEffect(() => {
    let ignore = false;
    const fetchInitialMostPlayed = async () => {
      const albums = await fetchMostPlayedAlbums(0, 8);
      if (!ignore) setMostPlayedAlbums(albums || []);
    };

    if (subsonicEnabled && loggedIn) {
      fetchInitialMostPlayed();
    }
    return () => {
      ignore = true;
    };
  }, [subsonicEnabled, loggedIn]);

  useEffect(() => {
    if (!subsonicEnabled) {
      setUserAvatar(null);
      return;
    }

    async function fetchUserAvatar() {
      try {
        const avatarUrl = subsonicService.getAvatar();
        setUserAvatar(avatarUrl);
      } catch (err) {
        console.error('Failed to fetch user avatar:', err);
      }
    }
    fetchUserAvatar();

    const unsubscribe = subsonicService.onCredentialsChanged(status => {
      if (status.configured) {
        fetchUserAvatar();
      } else setUserAvatar(null);
    });

    return () => {
      unsubscribe();
    };
  }, [subsonicEnabled]);

  if (offline) {
    return (
      <View style={styles.root}>
        <View style={styles.offlineContainer}>
          <WifiOff size={48} color={colors.textMuted} />
          <Text style={styles.offlineTitle}>You are offline</Text>
          <Text style={styles.offlineMessage}>
            Check your connection and try again.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry"
            accessibilityState={{ disabled: retrying, busy: retrying }}
            disabled={retrying}
            onPress={retryConnection}
            style={[styles.retryButton, { opacity: retrying ? 0.6 : 1 }]}
          >
            {retrying && (
              <ActivityIndicator size="small" color={colors.background} />
            )}
            <Text style={styles.retryText}>
              {retrying ? 'Retrying…' : 'Retry'}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[styles.container]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.textMuted}
            progressBackgroundColor={colors.secondLayer}
            colors={[colors.text]}
          />
        }
        scrollEventThrottle={16}
      >
        <View style={styles.greetingWrapper}>
          <TouchableScale
            style={[
              styles.settingsButton,
              subsonicEnabled && loggedIn
                ? { padding: 0, flexDirection: 'row', alignItems: 'center' }
                : {},
            ]}
            onPress={openUserFlyout}
          >
            {subsonicEnabled && loggedIn ? (
              <>
                <Image src={userAvatar || undefined} width={40} height={40} />
                <ChevronDown
                  size={16}
                  color={colors.text}
                  style={{ margin: 8 }}
                />
              </>
            ) : (
              <Cog size={24} color={colors.text} />
            )}
          </TouchableScale>
          <View style={{ minWidth: 0, flexShrink: 1, flex: 1 }}>
            <Text numberOfLines={2} style={styles.greeter}>
              {getGreeting(subsonicService.username)}
            </Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableScale accessibilityLabel="Connect to" style={styles.carButton} onPress={openRemote}>
              {connecting ? <ActivityIndicator color={colors.text} /> : (
                <MonitorSmartphone size={24} color={activeDesktop ? '#22c55e' : colors.text} />
              )}
            </TouchableScale>
            <TouchableScale
              style={styles.carButton}
              onPress={() =>
                navigation.getParent()?.getParent()?.navigate('CarHome')
              }
            >
              <Car size={24} color={colors.text} />
            </TouchableScale>
          </View>
        </View>
        {loggedIn && subsonicEnabled ? (
          <FeaturedAlbum
            key={`featured-${refreshKey}`}
            title="Featured"
            fetchRandomAlbums={fetchRandomAlbums}
          />
        ) : (
          <FeaturedStation
            key={`featured-station-${refreshKey}`}
            title="Featured"
            fetchRandomStations={fetchTrendingStations}
          />
        )}
        {loggedIn && subsonicEnabled && mostPlayedAlbums.length > 0 && (
          <View style={styles.mostPlayedGrid}>
            {mostPlayedAlbums.map(item => (
              <TouchableScale
                key={item.id}
                onPress={() =>
                  navigation.navigate('Album', {
                    pageTitle: item.title,
                    album: item,
                  })
                }
                style={styles.mostPlayedItem}
              >
                <View style={styles.mostPlayedCover}>
                  <Image
                    src={
                      subsonicService.getCoverArtUrl(item.coverArt, 56) ||
                      undefined
                    }
                    style={{ width: 56, height: 56 }}
                    resizeMode="cover"
                  />
                </View>
                <Text numberOfLines={2} style={styles.mostPlayedText}>
                  {item.name}
                </Text>
              </TouchableScale>
            ))}
          </View>
        )}
        {loggedIn && subsonicEnabled && (
          <AlbumCarousel
            key={`most-played-${refreshKey}`}
            title="Most Played Albums"
            fetchAlbums={fetchMostPlayedAlbums}
          />
        )}
        {loggedIn && subsonicEnabled && (
          <AlbumCarousel
            key={`newly-added-${refreshKey}`}
            title="Newly Added Albums"
            fetchAlbums={fetchNewlyAddedAlbums}
          />
        )}
        {recentlyPlayed.length > 0 && (
          <StationCarousel
            key={`recently-played-${refreshKey}`}
            title="Recently Played Stations"
            fetchStations={fetchRecentlyPlayed}
          />
        )}
        <StationCarousel
          key={`trending-${refreshKey}`}
          title="Trending Stations"
          fetchStations={fetchTrendingStations}
        />
        <StationCarousel
          key={`top-local-${refreshKey}`}
          title="Top Local"
          fetchStations={fetchTopLocalStations}
        />
        <StationCarousel
          key={`top-music-${refreshKey}`}
          title="Top Music Stations"
          fetchStations={fetchTopMusicStations}
        />
        <StationCarousel
          key={`newly-added-stations-${refreshKey}`}
          title="Newly Added Stations"
          fetchStations={fetchRecentlyAdded}
        />
        <StationCarousel
          key={`local-news-${refreshKey}`}
          title="Local News Stations"
          fetchStations={fetchLocalNewsStations}
        />
        <StationCarousel
          key={`pop-${refreshKey}`}
          title="Pop Music Stations"
          fetchStations={fetchLocalPopStations}
        />
        <StationCarousel
          key={`rock-${refreshKey}`}
          title="Rock Stations"
          fetchStations={fetchTopRockStations}
        />
        <StationCarousel
          key={`sports-${refreshKey}`}
          title="Sports Stations"
          fetchStations={fetchTopSportsStations}
        />
      </ScrollView>
    </View>
  );
}

function HomeScreen() {
  return (
    <CommonStackNavigator Screen={HomeScreenInternal} screenName="HomeMain" />
  );
}

export default HomeScreen;
