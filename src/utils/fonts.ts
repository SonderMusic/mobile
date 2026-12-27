import { Platform, type TextStyle } from 'react-native';

// The bundled fonts are static instances of a single weight/style, so a weight
// has to be picked by family name instead of by `fontWeight`. Family names
// differ per platform because React Native resolves `fontFamily` differently:
//   - iOS matches the PostScript name baked into the file
//     ("Unbounded-Bold", "InstrumentSansCondensed-Bold", "Inter18pt-Bold")
//   - Android loads assets/fonts/<fontFamily>.ttf, i.e. the file name without
//     the extension ("Unbounded-Bold", "InstrumentSans_Condensed-Bold",
//     "Inter_18pt-Bold")
export type AppFont =
  | 'inter'
  | 'instrumentSans'
  | 'instrumentSansCondensed'
  | 'instrumentSansSemiCondensed'
  | 'jetBrainsMono'
  | 'unbounded';

interface FontDefinition {
  /** Android asset prefix, including the separator before the weight. */
  androidPrefix: string;
  /** iOS PostScript prefix, including the separator before the weight. */
  iosPrefix: string;
  /** Static weights that actually ship with the family. */
  weights: readonly number[];
  hasItalics: boolean;
}

const FONT_DEFINITIONS: Record<AppFont, FontDefinition> = {
  inter: {
    androidPrefix: 'Inter_18pt-',
    iosPrefix: 'Inter18pt-',
    // Inter_18pt-ExtraBold.ttf is not part of the bundled set, so 800 falls
    // back to Black, the closest available weight.
    weights: [100, 200, 300, 400, 500, 600, 700, 900],
    hasItalics: true,
  },
  instrumentSans: {
    androidPrefix: 'InstrumentSans-',
    iosPrefix: 'InstrumentSans-',
    weights: [400, 500, 600, 700],
    hasItalics: true,
  },
  instrumentSansCondensed: {
    androidPrefix: 'InstrumentSans_Condensed-',
    iosPrefix: 'InstrumentSansCondensed-',
    weights: [400, 500, 600, 700],
    hasItalics: true,
  },
  instrumentSansSemiCondensed: {
    androidPrefix: 'InstrumentSans_SemiCondensed-',
    iosPrefix: 'InstrumentSansSemiCondensed-',
    weights: [400, 500, 600, 700],
    hasItalics: true,
  },
  jetBrainsMono: {
    androidPrefix: 'JetBrainsMono-',
    iosPrefix: 'JetBrainsMono-',
    // The upright ExtraLight face is not bundled and there is no Black weight,
    // so 200 resolves to Light and 900 resolves to ExtraBold.
    weights: [100, 300, 400, 500, 600, 700, 800],
    hasItalics: true,
  },
  unbounded: {
    androidPrefix: 'Unbounded-',
    iosPrefix: 'Unbounded-',
    weights: [200, 300, 400, 500, 600, 700, 800, 900],
    hasItalics: false,
  },
};

const WEIGHT_NAMES: Record<number, string> = {
  100: 'Thin',
  200: 'ExtraLight',
  300: 'Light',
  400: 'Regular',
  500: 'Medium',
  600: 'SemiBold',
  700: 'Bold',
  800: 'ExtraBold',
  900: 'Black',
};

const NAMED_WEIGHTS: Record<string, number> = {
  thin: 100,
  ultralight: 200,
  extralight: 200,
  light: 300,
  normal: 400,
  regular: 400,
  medium: 500,
  semibold: 600,
  demibold: 600,
  bold: 700,
  extrabold: 800,
  heavy: 800,
  black: 900,
};

function normalizeWeight(weight: TextStyle['fontWeight']): number {
  if (typeof weight === 'number') {
    return weight;
  }
  if (typeof weight === 'string') {
    const numeric = Number(weight);
    if (!Number.isNaN(numeric)) {
      return numeric;
    }
    // RN only accepts 'normal' | 'bold' | numeric, but the codebase also uses
    // 'medium' / 'semibold'. Normalizing here keeps those styles working.
    return NAMED_WEIGHTS[weight.toLowerCase().replace(/[\s_-]/g, '')] ?? 400;
  }
  return 400;
}

/**
 * Returns the closest shipped weight for a family. Ties resolve upwards, which
 * preserves the existing behaviour of mapping Inter 800 to Black rather than
 * Bold.
 */
function closestWeight(weight: number, available: readonly number[]): number {
  return available.reduce((best, candidate) =>
    Math.abs(candidate - weight) <= Math.abs(best - weight) ? candidate : best,
  );
}

/**
 * Resolves a weight/style to a bundled font family name.
 *
 * The family defaults to Inter so existing call sites keep working. Pass one of
 * the `AppFont` keys to opt into another bundled family:
 *
 *   getFontFamily(700, 'normal', 'unbounded')
 *   getFontFamily(500, 'italic', 'instrumentSans')
 *
 * Families that do not ship every weight fall back to the nearest available
 * one (for example, Instrument Sans 800 resolves to Bold). Unbounded has no
 * italic files, so italic requests resolve to the upright face.
 */
export function getFontFamily(
  weight: TextStyle['fontWeight'],
  fontStyle?: TextStyle['fontStyle'],
  font: AppFont = 'instrumentSans',
): string {
  const definition = FONT_DEFINITIONS[font];
  const clamped = Math.min(900, Math.max(100, Math.round(normalizeWeight(weight) / 100) * 100));
  const resolved = closestWeight(clamped, definition.weights);
  const name = WEIGHT_NAMES[resolved] ?? 'Regular';
  const italic = fontStyle === 'italic' && definition.hasItalics;
  const prefix = Platform.OS === 'android' ? definition.androidPrefix : definition.iosPrefix;

  if (italic) {
    // The regular italic file drops "Regular" from the name: Inter18pt-Italic,
    // InstrumentSans-Italic, InstrumentSansCondensed-Italic, etc.
    return resolved === 400 ? `${prefix}Italic` : `${prefix}${name}Italic`;
  }

  return `${prefix}${name}`;
}

// Android appends `_bold`/`_italic` to the family name when a weight is set,
// which points at files that do not exist. Pinning the weight to normal makes
// it load the exact file selected by `getFontFamily`.
export const androidFontWeightOverride =
  Platform.OS === 'android' ? { fontWeight: 'normal' as const } : null;
