/** eslint-disable react-native/no-inline-styles */
import { Image, StyleSheet, View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePlaybackTarget } from '../hooks/usePlaybackTarget';
import { disconnect } from '../stores/sonder-remote';
import { Disc3, Heart, Pause, Play, SkipForward } from 'lucide-react-native';
import { useAppTheme } from '../contexts/theme-context';
import { useFavourites } from '../contexts/favourites-context';
import { useSubsonic } from '../contexts/subsonic-context';
import LinearGradient from 'react-native-linear-gradient';
import TouchableScale from './touchable-scale';
import { formatArtists } from '../utils/format';
import Text from './text';
import { BitPerfectLabel } from './bit-perfect-label';

function TabBar({
  state,
  descriptors,
  navigation,
}: {
  state: ReturnType<typeof createBottomTabNavigator>['getStateForRoute'];
  descriptors: ReturnType<typeof createBottomTabNavigator>['getDescriptor'];
  navigation: ReturnType<typeof createBottomTabNavigator>['navigation'];
}) {
  const {
    theme: { colors, shadows },
  } = useAppTheme();
  const { bottom } = useSafeAreaInsets();
  const { subsonicEnabled } = useSubsonic();
  const { isFavourite, toggleFavourite } = useFavourites();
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
    resume,
    pause,
  } = usePlaybackTarget();
  const desktop = remote?.desktop;
  const lastDesktop = useRef<typeof desktop>(undefined);
  useEffect(() => {
    const switched = lastDesktop.current !== desktop;
    lastDesktop.current = desktop;
    if (!desktop || !local.isPlaying) return;
    if (switched) local.pause();
    else disconnect();
  }, [desktop, local.isPlaying, local.pause]);
  const colorScheme = useAppTheme().resolvedTheme;
  const [coverError, setCoverError] = useState(false);
  const openNowPlaying = () => {
    navigation.navigate('NowPlaying' as never);
  };

  useEffect(() => {
    setCoverError(false);
  }, [coverUrl]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          bottom: 0,
          position: 'absolute',
          boxShadow: shadows.main,
          left: 0,
          right: 0,
          paddingHorizontal: 12,
          paddingBottom: bottom,
          gap: 4,
        },
        item: {
          flex: 1,
          padding: 12,
          gap: 8,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          paddingHorizontal: 16,
          paddingVertical: 10,
          borderRadius: 50,
        },
        selectedItem: {
          backgroundColor: colors.text,
        },
        itemWrapper: {
          flex: 1,
          borderRadius: 18,
          overflow: 'hidden',
        },
        miniPlayer: {
          flexDirection: 'row',
          gap: 8,
          padding: 8,
          borderRadius: 16,
          flex: 1,
          width: '100%',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: colors.secondLayer,
          borderWidth: 0.5,
          borderColor: colors.subtle,
        },
        miniPlayerInfoWrap: {
          flexDirection: 'row',
          gap: 12,
          alignItems: 'center',
          flex: 1,
          minWidth: 0,
        },
        miniPlayerTextWrap: {
          flexDirection: 'column',
          gap: 2,
          flex: 1,
          minWidth: 0,
        },
        miniPlayerControls: {
          flexDirection: 'row',
          gap: 16,
          alignItems: 'center',
          flexShrink: 0,
        },
        gradient: {
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: 150, // adjust to taste
        },
      }),
    [bottom, shadows.main, colors],
  );

  return (
    <>
      <View style={styles.container}>
        <LinearGradient
          colors={[colorScheme === 'dark' ? '#000000E4' : '#FFFFFFF8', 'transparent']}
          start={{ x: 0, y: 1 }}
          end={{ x: 0, y: 0 }}
          style={styles.gradient}
        />
        {(remote || currentSong || currentStation || isPlaying) && (
          <TouchableScale
            onPress={openNowPlaying}
            style={styles.miniPlayer}
            scale={0.98}
          >
            <View style={styles.miniPlayerInfoWrap}>
              {!coverUrl || coverError ? (
                <View
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 8,
                    backgroundColor: colors.secondLayerThin,
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <Disc3 size={16} color={colors.text} />
                </View>
              ) : (
                <Image
                  source={{ uri: coverUrl || undefined }}
                  style={{ width: 52, height: 52, borderRadius: 8 }}
                  onError={() => setCoverError(true)}
                />
              )}
              <View style={styles.miniPlayerTextWrap}>
                <Text
                  style={{
                    color: colors.text,
                    fontSize: 16,
                    fontWeight: 'bold',
                    overflow: 'hidden',
                  }}
                  numberOfLines={1}
                >
                  {remote
                    ? remoteTrack?.name || 'Nothing is playing'
                    : currentSong?.title ||
                      currentStationSong?.track?.title ||
                      currentStation?.name ||
                      'Unknown Title'}
                </Text>
                {(remote || currentSong || currentStationSong) && (
                  <Text
                    style={{
                      color: colors.textMuted,
                      fontSize: 14,
                      opacity: 0.7,
                    }}
                    numberOfLines={1}
                  >
                    {remote
                      ? [remoteTrack?.artist, remote.desktop.name]
                          .filter(Boolean)
                          .join(' · ')
                      : currentSong
                      ? formatArtists(currentSong.artists) || 'Unknown Artist'
                      : currentStationSong &&
                        currentStationSong.track &&
                        currentStationSong.track.artist
                      ? currentStationSong.track.artist
                      : ''}
                  </Text>
                )}
              </View>
            </View>
            {canControl && (
              <View style={styles.miniPlayerControls}>
                <TouchableScale
                  onPress={() => {
                    if (isPlaying) {
                      pause();
                    } else {
                      resume();
                    }
                  }}
                  style={{
                    padding: 12,
                    borderRadius: 64,
                    backgroundColor: colors.text,
                  }}
                >
                  {isPlaying ? (
                    <Pause
                      size={20}
                      color={colors.background}
                      fill={colors.background}
                      strokeWidth={0.1}
                    />
                  ) : (
                    <Play
                      size={20}
                      color={colors.background}
                      fill={colors.background}
                      strokeWidth={0.1}
                    />
                  )}
                </TouchableScale>
                {(remote || currentSong) && (
                  <TouchableScale
                    onPress={playNext}
                    style={{ padding: 8, borderRadius: 64 }}
                  >
                    <SkipForward size={20} color={colors.text} />
                  </TouchableScale>
                )}
                {currentStation && (
                  <TouchableScale
                    onPress={() => toggleFavourite(currentStation)}
                    style={{ padding: 12, borderRadius: 64 }}
                  >
                    <Heart
                      size={20}
                      color={
                        isFavourite(currentStation.id) ? '#ef4444' : colors.text
                      }
                      fill={isFavourite(currentStation.id) ? '#ef4444' : 'none'}
                    />
                  </TouchableScale>
                )}
              </View>
            )}
          </TouchableScale>
        )}
        <View style={{ flexDirection: 'row', flex: 1, gap: 8 }}>
          {state.routes
            .filter((route: { name: string }) => {
              if (!subsonicEnabled) {
                if (route.name === 'Radio') return false;
                return true;
              } else return true;
            })
            .map(
              (
                route: {
                  key: string;
                  name: string;
                  params?: Record<string, unknown>;
                },
                index: number,
              ) => {
                const { options } = descriptors[route.key];

                const activeIndex = state.index;

                const isFocused = activeIndex === index;

                const onPress = () => {
                  const event = navigation.emit({
                    type: 'tabPress',
                    target: route.key,
                    canPreventDefault: true,
                  });

                  if (!isFocused && !event.defaultPrevented) {
                    navigation.navigate(route.name, route.params);
                  }
                };

                const onLongPress = () => {
                  navigation.emit({
                    type: 'tabLongPress',
                    target: route.key,
                  });
                };

                return (
                  <View key={route.key} style={styles.itemWrapper}>
                    <TouchableScale
                      accessibilityState={isFocused ? { selected: true } : {}}
                      accessibilityLabel={options.tabBarAccessibilityLabel}
                      testID={options.tabBarButtonTestID}
                      scale={0.9}
                      onPress={onPress}
                      onLongPress={onLongPress}
                      style={[styles.item]}
                    >
                      {options.tabBarIcon &&
                        options.tabBarIcon({
                          focused: isFocused,
                          color: isFocused ? colors.text : colors.textMuted,
                          size: 20,
                        })}
                      <Text
                        style={{
                          color: isFocused ? colors.text : colors.textMuted,
                          fontSize: 20,
                        }}
                      >
                        {route.name.toLowerCase()}
                      </Text>
                    </TouchableScale>
                  </View>
                );
              },
            )}
        </View>
        {!remote && <BitPerfectLabel />}
      </View>
    </>
  );
}

export default TabBar;
