/* eslint-disable react/no-unstable-nested-components */
import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, StatusBar, StyleSheet, View } from 'react-native';
import { SystemUi, NetworkType } from '../utils/systemUi';
import { useAppTheme } from '../contexts/theme-context';
import { useNavigation } from '@react-navigation/native';
import {
  Battery,
  BatteryLow,
  BatteryMedium,
  BatteryFull,
  ChevronLeft,
  Wifi,
  WifiOff,
  SignalHigh,
  BluetoothConnected,
  BluetoothOff,
} from 'lucide-react-native';
import NowPlaying from './carhome/now-playing';
import subsonicService from '../utils/subsonic';
import { getLocalArtworkUri } from '../utils/local-media';
import { useAudioPlayer } from '../contexts/audio-player-context';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

function CarHomeScreen() {
  const {
    theme: { colors },
  } = useAppTheme();
  const navigation = useNavigation();

  const [batteryLevel, setBatteryLevel] = useState(100);
  const [networkType, setNetworkType] = useState<NetworkType>('none');
  const [bluetoothConnected, setBluetoothConnected] = useState(false);
  const { currentSong, currentStationSong, currentStation } = useAudioPlayer()

  const coverUrl = useMemo(() => {
    if (currentSong) {
      const localCover = getLocalArtworkUri(currentSong);
      if (localCover) return localCover;
      if (currentSong.coverArt) {
        return subsonicService.getCoverArtUrl(currentSong.coverArt);
      }
    }

    if (currentStationSong) return currentStationSong.albumArt.imageUrl;

    if (currentStation?.favicon) {
      return currentStation.favicon;
    }

    return null;
  }, [currentStationSong, currentSong, currentStation]);

  useEffect(() => {
    SystemUi.enterCarHomeUi?.().catch(() => undefined);

    const batteryListener = SystemUi.onBatteryLevel(setBatteryLevel);
    const networkListener = SystemUi.onNetworkType(setNetworkType);
    const bluetoothListener = SystemUi.onBluetoothState(setBluetoothConnected);

    return () => {
      batteryListener.remove();
      networkListener.remove();
      bluetoothListener.remove();
      SystemUi.exitCarHomeUi?.().catch(() => undefined);
    };
  }, []);

  const insets = useSafeAreaInsets();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          backgroundColor: colors.background,
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingVertical: 8,
          paddingLeft: insets.left || 20,
          paddingRight: insets.right || 20,
          zIndex: 1001,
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
        headerActions: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 16,
        },
        backButton: {
          padding: 8,
          borderRadius: 64,
          backgroundColor: "#000",
          borderColor: colors.faint,
          borderWidth: 1,
        },
        title: {
          color: colors.text,
          fontSize: 24,
          fontWeight: '600',
        },
        statusItem: {
          alignItems: 'center',
          gap: 2,
        },
        statusLabel: {
          color: colors.textMuted,
          fontSize: 10,
        },
        content: {
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
        },
        text: {
          color: colors.textMuted,
          fontSize: 20,
          fontWeight: '600',
        },
        body: {
          flex: 1,
          flexDirection: 'row',
        },
      }),
    [colors, insets.left, insets.right],
  );

  const batteryIcon = () => {
    if (batteryLevel >= 100) return <BatteryFull size={24} color={colors.text} />;
    if (batteryLevel >= 80) return <BatteryFull size={24} color={colors.text} />;
    if (batteryLevel >= 40) return <BatteryMedium size={24} color={colors.text} />;
    if (batteryLevel >= 20) return <BatteryLow size={24} color={colors.text} />;
    return <Battery size={24} color={colors.text} />;
  };

  return (
    <View style={styles.container}>
      <StatusBar hidden />
      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={() => {
            SystemUi.exitCarHomeUi?.().catch(() => undefined);
            navigation.goBack();
          }}
        >
          <ChevronLeft size={28} color={"#FFF"} />
        </Pressable>
        <View style={styles.headerActions}>
          <View style={styles.statusItem}>
            {batteryIcon()}
          </View>
          <View style={styles.statusItem}>
            {networkType === 'wifi' ? (
              <Wifi size={24} color={colors.text} />
            ) : networkType === 'cellular' ? (
              <SignalHigh size={24} color={colors.text} />
            ) : (
              <WifiOff size={24} color={colors.textMuted} />
            )}
          </View>
          <View style={styles.statusItem}>
            {bluetoothConnected ? (
              <BluetoothConnected size={24} color={colors.primary} />
            ) : (
              <BluetoothOff size={24} color={colors.textMuted} />
            )}
          </View>
        </View>
      </View>
      {coverUrl ? (
        <View style={StyleSheet.absoluteFill}>
          <Image
            source={{ uri: coverUrl }}
            style={styles.backgroundArtwork}
            blurRadius={24}
          />
        </View>
      ) : null}
      <View pointerEvents="none" style={styles.backgroundOverlay} />

      <NowPlaying/>
    </View>
  );
}

export default CarHomeScreen;
