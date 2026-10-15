import React, { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  LayoutChangeEvent,
  StyleProp,
  StyleSheet,
  View,
  ViewProps,
  ViewStyle,
} from "react-native";
import Svg, {
  Defs,
  G,
  LinearGradient,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";

/**
 * React Native port of the web AuroraBackground.
 *
 * Requires: react-native-svg
 *
 * React Native has no repeating-linear-gradient, CSS blur or mask-image, so:
 *  - the repeating 100deg gradients are expanded into explicit SVG gradient stops,
 *  - the radial mask is drawn as an overlay in the background colour,
 *  - the CSS `blur-[10px]` is omitted (the gradients are already soft).
 * `background-attachment: fixed` is treated as "relative to this view".
 */

// ---------------------------------------------------------------------------
// Palette (same as the web component)
// ---------------------------------------------------------------------------
const GREEN_200 = "#bbf7d0";
const GREEN_300 = "#86efac";
const GREEN_500 = "#22c55e";
const GREEN_600 = "#16a34a";
const WHITE = "#ffffff";
const BLACK = "#000000";

type StopDef = [position: number, color: string, alpha?: number];

// repeating-linear-gradient(100deg, green-600 10%, green-300 15%, green-200 20%, white 25%, green-500 30%)
const AURORA: StopDef[] = [
  [0.1, GREEN_600],
  [0.15, GREEN_300],
  [0.2, GREEN_200],
  [0.25, WHITE],
  [0.3, GREEN_500],
];

// repeating-linear-gradient(100deg, black 0%, black 7%, transparent 10%, transparent 12%, black 16%)
const DARK: StopDef[] = [
  [0, BLACK],
  [0.07, BLACK],
  [0.1, BLACK, 0],
  [0.12, BLACK, 0],
  [0.16, BLACK],
];

// Same as DARK but with white (used as the element background in light mode)
const LIGHT: StopDef[] = [
  [0, WHITE],
  [0.07, WHITE],
  [0.1, WHITE, 0],
  [0.12, WHITE, 0],
  [0.16, WHITE],
];

const ANGLE_DEG = 100;

// ---------------------------------------------------------------------------
// Gradient helpers
// ---------------------------------------------------------------------------
type Rgba = { r: number; g: number; b: number; a: number };
type ExpandedStop = { offset: number; color: string; opacity: number };

const hexToRgb = (hex: string) => ({
  r: parseInt(hex.slice(1, 3), 16),
  g: parseInt(hex.slice(3, 5), 16),
  b: parseInt(hex.slice(5, 7), 16),
});

const toHex = (c: Rgba) => {
  const h = (n: number) =>
    Math.round(Math.min(255, Math.max(0, n)))
      .toString(16)
      .padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
};

const lerp = (a: Rgba, b: Rgba, t: number): Rgba => ({
  r: a.r + (b.r - a.r) * t,
  g: a.g + (b.g - a.g) * t,
  b: a.b + (b.b - a.b) * t,
  a: a.a + (b.a - a.a) * t,
});

/** Turns a CSS-style repeating gradient into a plain 0..1 stop list. */
function expandRepeating(defs: StopDef[], scale = 1): ExpandedStop[] {
  // `scale` stretches/compresses the pattern along the gradient line
  const stops = defs.map(([p, c, a]) => [p * scale, c, a] as StopDef);
  const first = stops[0][0];
  const last = stops[stops.length - 1][0];
  const period = last - first;
  const mMin = Math.ceil((0 - last) / period);
  const mMax = Math.floor((1 - first) / period);

  const all: { p: number; c: Rgba }[] = [];
  for (let m = mMin; m <= mMax; m++) {
    for (const [p, hex, a = 1] of stops) {
      all.push({ p: p + m * period, c: { ...hexToRgb(hex), a } });
    }
  }

  const colorAt = (t: number): Rgba => {
    for (let i = 0; i < all.length - 1; i++) {
      const s0 = all[i];
      const s1 = all[i + 1];
      if (s1.p > s0.p && t >= s0.p && t <= s1.p) {
        return lerp(s0.c, s1.c, (t - s0.p) / (s1.p - s0.p));
      }
    }
    return t < all[0].p ? all[0].c : all[all.length - 1].c;
  };

  const pts: { p: number; c: Rgba }[] = [{ p: 0, c: colorAt(0) }];
  for (const s of all) if (s.p > 1e-9 && s.p < 1 - 1e-9) pts.push(s);
  pts.push({ p: 1, c: colorAt(1) });

  let prev = 0;
  return pts.map(({ p, c }) => {
    prev = Math.max(prev, p);
    return { offset: prev, color: toHex(c), opacity: c.a };
  });
}

/** Start/end points of a CSS-angle gradient line inside a w x h box. */
function gradientLine(w: number, h: number, deg: number) {
  const th = (deg * Math.PI) / 180;
  const dx = Math.sin(th);
  const dy = -Math.cos(th);
  const len = Math.abs(w * Math.sin(th)) + Math.abs(h * Math.cos(th));
  return {
    x1: w / 2 - (dx * len) / 2,
    y1: h / 2 - (dy * len) / 2,
    x2: w / 2 + (dx * len) / 2,
    y2: h / 2 + (dy * len) / 2,
  };
}

let idCounter = 0;
const useGradientId = (prefix: string) => {
  const ref = useRef<string | null>(null);
  if (ref.current === null) ref.current = `${prefix}-${++idCounter}`;
  return ref.current;
};

// ---------------------------------------------------------------------------
// A single repeating-gradient "tile" (a rect with a CSS-style gradient)
// ---------------------------------------------------------------------------
function GradientDefs({
  id,
  stops,
  w,
  h,
  scale = 1,
}: {
  id: string;
  stops: StopDef[];
  w: number;
  h: number;
  scale?: number;
}) {
  const expanded = useMemo(
    () => expandRepeating(stops, scale),
    [stops, scale],
  );
  const { x1, y1, x2, y2 } = useMemo(
    () => gradientLine(w, h, ANGLE_DEG),
    [w, h],
  );
  return (
    <LinearGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
    >
      {expanded.map((s, i) => (
        <Stop
          key={i}
          offset={s.offset}
          stopColor={s.color}
          stopOpacity={s.opacity}
        />
      ))}
    </LinearGradient>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export interface AuroraBackgroundProps extends ViewProps {
  children?: ReactNode;
  /** Fade the aurora out towards the bottom-left (default: true). */
  showRadialGradient?: boolean;
  /** "dark" = black background (default), "light" = #e7f7ee background. */
  theme?: "dark" | "light";
  /**
   * Fades the streaks out vertically so they don't run to the bottom edge.
   * [start, end] as fractions of the height: fully visible above `start`,
   * fully gone below `end`. Pass `false` to let them run the full height.
   * Default: [0.35, 0.7].
   */
  streakFade?: [number, number] | false;
  /** Animate the ::after layer like the web `animate-aurora` (default: true). */
  animated?: boolean;
  /** Animation loop duration in ms (default: 60000, same as the web 60s). */
  duration?: number;
  style?: StyleProp<ViewStyle>;
}

export const AuroraBackground = ({
  children,
  showRadialGradient = true,
  theme = "dark",
  streakFade = [0.35, 0.7],
  animated = true,
  duration = 60000,
  style,
  ...props
}: AuroraBackgroundProps) => {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const progress = useRef(new Animated.Value(0)).current;

  const backgroundColor = theme === "dark" ? BLACK : "#e7f7ee";
  const elementOverlay = theme === "dark" ? DARK : LIGHT;

  const auroraA = useGradientId("auroraA");
  const overlayA = useGradientId("overlayA");
  const auroraB = useGradientId("auroraB");
  const overlayB = useGradientId("overlayB");
  const fadeId = useGradientId("fade");
  const streakFadeId = useGradientId("streakFade");

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((prev) =>
      prev && prev.w === width && prev.h === height
        ? prev
        : { w: width, h: height },
    );
    props.onLayout?.(e);
  };

  useEffect(() => {
    if (!animated || !size) return;
    progress.setValue(0);
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [animated, duration, size?.w, size?.h, progress]);

  const W = size?.w ?? 0;
  const H = size?.h ?? 0;

  // The web version scrolls a 200%-wide tiled layer by ~3W. With plain 2W tiles
  // each tile's gradient restarts at its edge, so a hard seam sweeps across the
  // screen and the streaks seem to "cut off" after a few seconds.
  //
  // Fix: keep tiles <= 2W wide (large single paths can be dropped by the GPU),
  // but make the tile width an exact whole number of stripe periods, so the
  // pattern is identical across tile boundaries (no seam). The scroll distance
  // is also a whole number of periods, so the loop restarts invisibly.
  const sinT = Math.abs(Math.sin((ANGLE_DEG * Math.PI) / 180));
  const cosT = Math.abs(Math.cos((ANGLE_DEG * Math.PI) / 180));
  const period = 0.16 * (2 * W * sinT + H * cosT); // stripe period along the gradient line
  const periodX = period / sinT; // the same period measured horizontally
  const ready = periodX > 0;
  const tileCount0 = ready ? Math.max(1, Math.floor((2 * W) / periodX)) : 1;
  const tileW = ready ? tileCount0 * periodX : 0; // whole periods, <= 2W
  const loops = ready ? Math.max(1, Math.round((3 * W) / periodX)) : 1;
  const travel = ready ? loops * periodX : 0; // scroll distance, whole periods (~3W)
  const tiles = ready ? Math.ceil((W + travel) / tileW) : 0;
  const Wv = tiles * tileW; // width of the scrolling layer
  const tileLine = tileW * sinT + H * cosT;
  const darkScale = tileLine > 0 ? period / tileLine / 0.16 : 1;

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -travel],
  });

  return (
    <View
      {...props}
      onLayout={onLayout}
      style={[styles.root, { backgroundColor }, style]}
    >
      {size && (
        <View style={styles.fill} pointerEvents="none">
          {/* Stack: opacity-50 */}
          <View
            style={[styles.fill, { opacity: 0.5 }]}
            needsOffscreenAlphaCompositing
          >
            {/* Element background: overlay 300% over aurora 200%, position 50% 50% */}
            <Svg width={W} height={H} style={styles.fill}>
              <Defs>
                <GradientDefs id={auroraA} stops={AURORA} w={2 * W} h={H} />
                <GradientDefs
                  id={overlayA}
                  stops={elementOverlay}
                  w={3 * W}
                  h={H}
                />
              </Defs>
              <G transform={`translate(${(W - 2 * W) / 2} 0)`}>
                <Rect width={2 * W} height={H} fill={`url(#${auroraA})`} />
              </G>
              <G transform={`translate(${(W - 3 * W) / 2} 0)`}>
                <Rect width={3 * W} height={H} fill={`url(#${overlayA})`} />
              </G>
            </Svg>

            {/* ::after layer: dark stripes over aurora 100%, opacity 0.7, animated */}
            <View
              style={[styles.fill, { opacity: 0.7 }]}
              needsOffscreenAlphaCompositing
            >
              <Svg width={W} height={H} style={styles.fill}>
                <Defs>
                  <GradientDefs id={auroraB} stops={AURORA} w={W} h={H} />
                </Defs>
                <Rect width={W} height={H} fill={`url(#${auroraB})`} />
              </Svg>

              {ready && (
                <Animated.View
                  style={{
                    position: "absolute",
                    left: 0,
                    top: 0,
                    width: Wv,
                    height: H,
                    transform: [{ translateX: animated ? translateX : 0 }],
                  }}
                >
                  {/* phase-aligned tiles = one seamless striped layer */}
                  <Svg width={Wv} height={H}>
                    <Defs>
                      <GradientDefs
                        id={overlayB}
                        stops={DARK}
                        w={tileW}
                        h={H}
                        scale={darkScale}
                      />
                    </Defs>
                    {Array.from({ length: tiles }, (_, k) => (
                      <G key={k} transform={`translate(${k * tileW} 0)`}>
                        {/* +1 overlap hides anti-aliasing hairlines between tiles */}
                        <Rect
                          width={tileW + 1}
                          height={H}
                          fill={`url(#${overlayB})`}
                        />
                      </G>
                    ))}
                  </Svg>
                </Animated.View>
              )}
            </View>
          </View>

          {/* mask-image: radial-gradient(ellipse at 100% 0%, black 10%, transparent 70%) */}
          {showRadialGradient && (
            <Svg width={W} height={H} style={styles.fill}>
              <Defs>
                <RadialGradient
                  id={fadeId}
                  gradientUnits="userSpaceOnUse"
                  cx={W}
                  cy={0}
                  rx={W * Math.SQRT2}
                  ry={H * Math.SQRT2}
                >
                  <Stop offset={0} stopColor={backgroundColor} stopOpacity={0} />
                  <Stop offset={0.1} stopColor={backgroundColor} stopOpacity={0} />
                  <Stop offset={0.7} stopColor={backgroundColor} stopOpacity={1} />
                  <Stop offset={1} stopColor={backgroundColor} stopOpacity={1} />
                </RadialGradient>
              </Defs>
              <Rect width={W} height={H} fill={`url(#${fadeId})`} />
            </Svg>
          )}

          {/* vertical cut-off: streaks fade out instead of running to the bottom */}
          {streakFade && (
            <Svg width={W} height={H} style={styles.fill}>
              <Defs>
                <LinearGradient
                  id={streakFadeId}
                  gradientUnits="userSpaceOnUse"
                  x1={0}
                  y1={0}
                  x2={0}
                  y2={H}
                >
                  <Stop offset={0} stopColor={backgroundColor} stopOpacity={0} />
                  <Stop
                    offset={streakFade[0]}
                    stopColor={backgroundColor}
                    stopOpacity={0}
                  />
                  <Stop
                    offset={streakFade[1]}
                    stopColor={backgroundColor}
                    stopOpacity={1}
                  />
                  <Stop offset={1} stopColor={backgroundColor} stopOpacity={1} />
                </LinearGradient>
              </Defs>
              <Rect width={W} height={H} fill={`url(#${streakFadeId})`} />
            </Svg>
          )}
        </View>
      )}
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  fill: {
    ...StyleSheet.absoluteFill,
    overflow: "hidden",
  },
});

export default AuroraBackground;
