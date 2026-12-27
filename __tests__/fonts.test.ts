import { Platform } from 'react-native';
import { getFontFamily } from '../src/utils/fonts';

const originalOS = Platform.OS;

function onPlatform(os: typeof Platform.OS, run: () => void) {
  Platform.OS = os;
  try {
    run();
  } finally {
    Platform.OS = originalOS;
  }
}

describe('getFontFamily', () => {
  it('resolves the configured default family and still supports Inter', () => {
    onPlatform('ios', () => {
      expect(getFontFamily(400)).toBe('InstrumentSans-Regular');
      expect(getFontFamily(700)).toBe('InstrumentSans-Bold');
      expect(getFontFamily(700, 'italic')).toBe('InstrumentSans-BoldItalic');
      expect(getFontFamily(400, 'italic')).toBe('InstrumentSans-Italic');
      // Instrument Sans 800 is not bundled, so it resolves to Bold.
      expect(getFontFamily(800)).toBe('InstrumentSans-Bold');

      expect(getFontFamily(400, undefined, 'inter')).toBe('Inter18pt-Regular');
      expect(getFontFamily(400, 'italic', 'inter')).toBe('Inter18pt-Italic');
      // Inter 800 is not bundled, so it resolves to Black.
      expect(getFontFamily(800, undefined, 'inter')).toBe('Inter18pt-Black');
    });

    onPlatform('android', () => {
      expect(getFontFamily(400)).toBe('InstrumentSans-Regular');
      expect(getFontFamily(600, 'italic')).toBe(
        'InstrumentSans-SemiBoldItalic',
      );
      expect(getFontFamily(400, undefined, 'inter')).toBe(
        'Inter_18pt-Regular',
      );
      expect(getFontFamily(600, 'italic', 'inter')).toBe(
        'Inter_18pt-SemiBoldItalic',
      );
    });
  });

  it('resolves Instrument Sans, including italics', () => {
    onPlatform('ios', () => {
      expect(getFontFamily(400, 'normal', 'instrumentSans')).toBe(
        'InstrumentSans-Regular',
      );
      expect(getFontFamily(600, 'italic', 'instrumentSans')).toBe(
        'InstrumentSans-SemiBoldItalic',
      );
      expect(getFontFamily(400, 'italic', 'instrumentSans')).toBe(
        'InstrumentSans-Italic',
      );
      // Instrument Sans only ships 400-700.
      expect(getFontFamily(900, 'normal', 'instrumentSans')).toBe(
        'InstrumentSans-Bold',
      );
    });

    onPlatform('android', () => {
      expect(getFontFamily(500, 'normal', 'instrumentSans')).toBe(
        'InstrumentSans-Medium',
      );
      expect(getFontFamily(500, 'italic', 'instrumentSans')).toBe(
        'InstrumentSans-MediumItalic',
      );
    });
  });

  it('maps the condensed variants to their platform-specific names', () => {
    onPlatform('ios', () => {
      expect(getFontFamily(700, 'normal', 'instrumentSansCondensed')).toBe(
        'InstrumentSansCondensed-Bold',
      );
      expect(
        getFontFamily(600, 'italic', 'instrumentSansSemiCondensed'),
      ).toBe('InstrumentSansSemiCondensed-SemiBoldItalic');
    });

    onPlatform('android', () => {
      expect(getFontFamily(700, 'normal', 'instrumentSansCondensed')).toBe(
        'InstrumentSans_Condensed-Bold',
      );
      expect(
        getFontFamily(400, 'italic', 'instrumentSansSemiCondensed'),
      ).toBe('InstrumentSans_SemiCondensed-Italic');
    });
  });

  it('resolves Unbounded weights and falls back to upright for italics', () => {
    onPlatform('ios', () => {
      expect(getFontFamily(400, 'normal', 'unbounded')).toBe(
        'Unbounded-Regular',
      );
      expect(getFontFamily(200, 'normal', 'unbounded')).toBe(
        'Unbounded-ExtraLight',
      );
      expect(getFontFamily(900, 'italic', 'unbounded')).toBe('Unbounded-Black');
    });

    onPlatform('android', () => {
      expect(getFontFamily(300, 'normal', 'unbounded')).toBe('Unbounded-Light');
      expect(getFontFamily(800, 'normal', 'unbounded')).toBe(
        'Unbounded-ExtraBold',
      );
    });
  });

  it('resolves JetBrains Mono weights and italics', () => {
    onPlatform('ios', () => {
      expect(getFontFamily(400, 'normal', 'jetBrainsMono')).toBe(
        'JetBrainsMono-Regular',
      );
      expect(getFontFamily(600, 'italic', 'jetBrainsMono')).toBe(
        'JetBrainsMono-SemiBoldItalic',
      );
      expect(getFontFamily(400, 'italic', 'jetBrainsMono')).toBe(
        'JetBrainsMono-Italic',
      );
      // JetBrains Mono ships no upright ExtraLight or Black face.
      expect(getFontFamily(200, 'normal', 'jetBrainsMono')).toBe(
        'JetBrainsMono-Light',
      );
      expect(getFontFamily(900, 'normal', 'jetBrainsMono')).toBe(
        'JetBrainsMono-ExtraBold',
      );
    });

    onPlatform('android', () => {
      expect(getFontFamily(500, 'normal', 'jetBrainsMono')).toBe(
        'JetBrainsMono-Medium',
      );
      expect(getFontFamily(100, 'italic', 'jetBrainsMono')).toBe(
        'JetBrainsMono-ThinItalic',
      );
    });
  });

  it('accepts named weights and clamps out-of-range values', () => {
    onPlatform('ios', () => {
      expect(getFontFamily('semibold', 'normal', 'instrumentSans')).toBe(
        'InstrumentSans-SemiBold',
      );
      expect(getFontFamily(50, 'normal', 'inter')).toBe('Inter18pt-Thin');
      expect(getFontFamily(1000, 'normal', 'inter')).toBe('Inter18pt-Black');
    });
  });
});
