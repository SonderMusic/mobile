/**
 * Full-bleed artwork used as the backdrop of the queue, history and cast
 * screens.
 *
 * `blurRadius` looks like a blur, but it is not one the GPU ever sees: Fresco
 * runs an iterative box blur over the decoded bitmap before the frame is
 * rasterised. That is why the old backdrop looked coarse and smeared, and why
 * opening these screens cost a full-resolution decode plus CPU blur.
 *
 * Android 12+ can blur the rendered view instead (`filter: blur()` maps to
 * RenderEffect), which is a true Gaussian done by the compositor. It also
 * leaves the source bitmap untouched, so nothing extra is decoded. Newer
 * Android gets that path; older Android and iOS keep the decode-time blur
 * (`blurRadius`) as a fallback, since iOS gates CSS-style filters behind a
 * feature flag.
 */

import { Image, Platform, StyleSheet, View } from 'react-native';

/** Standard deviation in dp. ~15dp reads as a soft, photographic backdrop. */
const BLUR_SIGMA = 15;
/** Matches the previous backdrop's strength on platforms without GPU blur. */
const FALLBACK_BLUR_RADIUS = 46;
/**
 * The GPU blur tiles with DECAL, so the layer's outer ~3σ fades to transparent
 * and the screen underneath shows through. The blurred layer is drawn this far
 * past every edge, and the parent clips it back to the screen, which keeps the
 * fade outside the visible area.
 */
const EDGE_OVERDRAW = Math.ceil(BLUR_SIGMA * 4);

const CAN_BLUR_ON_GPU =
  Platform.OS === 'android' &&
  typeof Platform.Version === 'number' &&
  Platform.Version >= 31;

export interface BlurredArtworkBackgroundProps {
  uri?: string | null;
}

export default function BlurredArtworkBackground({
  uri,
}: BlurredArtworkBackgroundProps) {
  if (!uri) {
    return (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.black]}
      />
    );
  }

  if (CAN_BLUR_ON_GPU) {
    return (
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.gpu]}>
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
      </View>
    );
  }

  return (
    <Image
      source={{ uri }}
      style={[StyleSheet.absoluteFill, styles.fallback]}
      resizeMode="cover"
      blurRadius={FALLBACK_BLUR_RADIUS}
    />
  );
}

const OVERSCAN = 1.1;

const styles = StyleSheet.create({
  black: {
    backgroundColor: '#000000',
  },
  gpu: {
    overflow: 'hidden',
    filter: `blur(${BLUR_SIGMA}px) brightness(0.5)`,
    transform: [{ scale: OVERSCAN }],
  },
  fallback: {
    filter: 'brightness(0.5)',
  },
});
