/**
 * Muted, looping Canvas video drawn over the static album artwork.
 *
 * Rendering approach follows cosmictaserdev-creator/Convx (GPL-3.0),
 * `ui/player/CanvasArtworkPlayer.kt`: fade the video in only after its first
 * frame, stop it when playback stops or the app leaves the foreground, and
 * report errors so the caller can try the next provider's match.
 */

import { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Video from 'react-native-video';
import type { CanvasArtwork } from '../services/canvas/types';
import { preferredAnimationUrl } from '../services/canvas/types';

export interface CanvasArtworkViewProps {
  artwork: CanvasArtwork;
  isPlaying: boolean;
  onError?: () => void;
  onReady?: () => void;
  style?: StyleProp<ViewStyle>;
}

export default function CanvasArtworkView({
  artwork,
  isPlaying,
  onError,
  onReady,
  style,
}: CanvasArtworkViewProps) {
  const url = preferredAnimationUrl(artwork);
  const [readyUrl, setReadyUrl] = useState<string | null>(null);
  const [appActive, setAppActive] = useState(
    AppState.currentState === 'active',
  );
  const opacity = useSharedValue(0);
  const isReady = url !== null && readyUrl === url;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextState => {
      setAppActive(nextState === 'active');
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    opacity.value = withTiming(isReady ? 1 : 0, { duration: 650 });
  }, [isReady, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  const handleReady = useCallback(() => {
    setReadyUrl(url);
    onReady?.();
  }, [onReady, url]);

  const handleError = useCallback(() => {
    setReadyUrl(null);
    onError?.();
  }, [onError]);

  if (!url) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, animatedStyle, style]}
    >
      <Video
        key={url}
        source={{ uri: url }}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        muted
        repeat
        paused={!isPlaying || !appActive}
        playInBackground={false}
        playWhenInactive={false}
        ignoreSilentSwitch="ignore"
        disableFocus
        useTextureView
        controls={false}
        onReadyForDisplay={handleReady}
        onError={handleError}
      />
    </Animated.View>
  );
}
