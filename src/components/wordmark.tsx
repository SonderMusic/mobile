import React from "react";
import type { DimensionValue, StyleProp, ViewStyle } from "react-native";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { WORDMARK_PATH } from "./wordmark-path";

/** The artwork is 1280 x 200, so width / height is always 6.4. */
const ASPECT = 1280 / 200;

export interface SonderWordmarkProps {
  /** Fill colour. */
  color?: string;
  /**
   * Width in dp or a percentage such as "100%". Height follows from the
   * artwork's proportions. If neither width nor height is given, the wordmark
   * fills the width of its parent.
   */
  width?: DimensionValue;
  /** Set the height instead and let the width follow. Ignored if `width` is given. */
  height?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 *   <SonderWordmark color="#fff" />                  // spans its parent's width
 *   <SonderWordmark color="#fff" width="80%" />      // 80% of the parent
 *   <SonderWordmark color="#fff" width={180} />      // fixed size
 *   <SonderWordmark color="#0A0A0A" height={24} />   // fixed height
 *
 * The parent needs a defined width (a screen-wide View, or `alignSelf: "stretch"`
 * inside a column). Padding on the parent is respected.
 */
export default function Wordmark({ color = "#0A0A0A", width, height, style }: SonderWordmarkProps) {
  const box: ViewStyle =
    width !== undefined
      ? { width, aspectRatio: ASPECT }
      : height !== undefined
        ? { height, aspectRatio: ASPECT }
        : { width: "100%", aspectRatio: ASPECT };

  // The wrapper gets its size from the aspect ratio, so it always has a definite
  // width and height. The Svg inside simply fills it. Putting the aspect ratio on
  // the Svg itself, with "100%" sizes, can resolve to a huge height and crash
  // Android with "Canvas: trying to draw too large bitmap".
  return (
    <View style={[box, style]} accessibilityRole="image" accessibilityLabel="sonder">
      <Svg width="100%" height="100%" viewBox="0 0 1280 200" preserveAspectRatio="xMidYMid meet">
        <Path d={WORDMARK_PATH} fill={color} fillRule="evenodd" />
      </Svg>
    </View>
  );
}
