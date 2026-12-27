import React from "react";
import { View, type DimensionValue, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";

/** The five slanted bars, in the icon's own coordinates (363.134 x 361.62). */
const ICON_PATH =
  "M0 114.244L55.931 81.967L55.931 252.156L0 284.446L0 114.244ZM76.797 69.318L132.728 37.027L132.728 293.621L76.797 325.912L76.797 69.318ZM153.594 112.315L209.54 80.024L209.54 252.156L153.594 284.446L153.594 112.315ZM230.406 32.276L286.337 0L286.337 329.33L230.406 361.62L230.406 32.276ZM307.203 138.834L363.134 106.557L363.134 218.731L307.203 251.021L307.203 138.834Z";

const W = 363.134;
const H = 361.62;
const ASPECT = W / H;

export interface SonderIconProps {
  /** Fill colour. */
  color?: string;
  /** Width in dp or a percentage. Height follows the artwork. Default 32. */
  size?: DimensionValue;
  style?: StyleProp<ViewStyle>;
}

/**
 *   <SonderIcon color="#fff" size={40} />
 *
 * The artwork is cropped tight, so there is no built-in padding.
 */
export default function Logo({ color = "#0A0A0A", size = 32, style }: SonderIconProps) {
  return (
    <View
      style={[{ width: size, aspectRatio: ASPECT }, style]}
      accessibilityRole="image"
      accessibilityLabel="sonder"
    >
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet">
        <Path d={ICON_PATH} fill={color} />
      </Svg>
    </View>
  );
}
