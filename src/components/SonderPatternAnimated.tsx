import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { BAR_W, COLUMNS, COS, DEFAULT_GAP, buildColumnPath } from "./sonderPattern";

/**
 * Seamless sonder bar pattern where each column drifts at its own speed and
 * direction. Fills its parent, so give the parent a size (or place this inside
 * an absolutely positioned container).
 *
 *   <View style={{ flex: 1, backgroundColor: "#0A0A0A" }}>
 *     <SonderPatternAnimated color="#fff" opacity={0.09} tileWidth={160} />
 *     {content}
 *   </View>
 *
 * - Needs only `react-native-svg`. The motion is React Native's own Animated
 *   with the native driver, so it runs on the UI thread.
 * - Each column moves by exactly one repeat per cycle, so the loop has no jump.
 * - Stops when the app is in the background and when the system asks for
 *   reduced motion.
 */

/** Signed dp per second for each column. Positive moves down, negative moves up. */
const DEFAULT_SPEEDS = [8, -13, 5, -10, 15] as const;
const MAX_SPEED = 40; // dp per second, hard cap

export interface SonderPatternAnimatedProps {
  /** Bar colour. */
  color?: string;
  /** Bar opacity, 0 to 1. */
  opacity?: number;
  /** Width in dp of one repeat of five bars. Everything scales with it. */
  tileWidth?: number;
  /** Gap between bars in icon units, the same in both directions. */
  gap?: number;
  /** Speed multiplier for all columns. 1 is the calm default. */
  speed?: number;
  /** Override the five column speeds in dp/s (+ down, - up). */
  speeds?: readonly [number, number, number, number, number];
  /** Hold still. Also what you get when reduced motion is on. */
  paused?: boolean;
  style?: StyleProp<ViewStyle>;
}

type ColumnProps = {
  d: string;
  step: number; // icon units per loop
  scale: number;
  width: number;
  height: number;
  color: string;
  opacity: number;
  /** signed dp/s */
  velocity: number;
  running: boolean;
};

const Column = memo(function Column({
  d, step, scale, width, height, color, opacity, velocity, running,
}: ColumnProps) {
  const progress = useRef(new Animated.Value(0)).current;
  const stepPx = step * scale;
  const seconds = velocity === 0 ? 0 : stepPx / Math.abs(velocity);

  useEffect(() => {
    if (!running || seconds === 0) {
      progress.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: seconds * 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [running, seconds, progress]);

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, velocity < 0 ? -stepPx : stepPx],
  });

  // The path covers the view plus one repeat above and below, so the svg is
  // taller than the view and starts one repeat above it.
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: 0,
        top: -stepPx,
        width,
        height: height + 2 * stepPx,
        transform: [{ translateY }],
      }}
    >
      <Svg
        width={width}
        height={height + 2 * stepPx}
        viewBox={`0 ${-step} ${width / scale} ${height / scale + 2 * step}`}
      >
        <Path d={d} fill={color} fillOpacity={opacity} />
      </Svg>
    </Animated.View>
  );
});

export default function SonderPatternAnimated({
  color = "#FFFFFF",
  opacity = 1,
  tileWidth = 160,
  gap = DEFAULT_GAP,
  speed = 1,
  speeds = DEFAULT_SPEEDS,
  paused = false,
  style,
}: SonderPatternAnimatedProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [reduceMotion, setReduceMotion] = useState(false);
  const [active, setActive] = useState(AppState.currentState === "active");

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const a = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    const b = AppState.addEventListener("change", (s) => setActive(s === "active"));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((s) =>
      Math.abs(s.width - width) < 1 && Math.abs(s.height - height) < 1 ? s : { width, height },
    );
  };

  const scale = tileWidth / ((BAR_W + gap) * COLUMNS.length);

  const columns = useMemo(() => {
    if (size.width === 0 || size.height === 0) return [];
    return COLUMNS.map(([, h], i) => ({
      d: buildColumnPath(i, size.width / scale, size.height / scale, gap),
      step: h + gap / COS,
      velocity: Math.max(-MAX_SPEED, Math.min(MAX_SPEED, (speeds[i] ?? 0) * speed)),
    }));
  }, [size.width, size.height, scale, gap, speed, speeds]);

  const running = !paused && !reduceMotion && active;

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={onLayout}
      style={[StyleSheet.absoluteFill, styles.clip, style]}
    >
      {columns.map((c, i) => (
        <Column
          key={i}
          {...c}
          scale={scale}
          width={size.width}
          height={size.height}
          color={color}
          opacity={opacity}
          running={running}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ clip: { overflow: "hidden" } });
