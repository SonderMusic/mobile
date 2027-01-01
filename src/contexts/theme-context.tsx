import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { useColorScheme } from 'react-native';
import {
  DarkTheme as NavigationDarkTheme,
  DefaultTheme as NavigationDefaultTheme,
  type Theme as NavigationTheme,
} from '@react-navigation/native';
import { getItem, setItem, STORES } from '../utils/storage';
import { androidFontWeightOverride, getFontFamily } from '../utils/fonts';

export type ThemeOption = 'light' | 'dark' | 'system';
export type ResolvedThemeOption = 'light' | 'dark';

export interface AppThemeColors {
  background: string;
  card: string;
  text: string;
  textMuted: string;
  border: string;
  primary: string;
  notification: string;
  secondLayer: string;
  secondLayerThin: string;
  secondLayerThinActive: string;
  faint: string;
  subtle: string;
  line: string;
  surface: string;
}

export interface AppThemeShadows {
  main: string;
  glass: string;
  floating: string;
}

export interface AppTheme {
  colors: AppThemeColors;
  shadows: AppThemeShadows;
}

interface ThemeContextValue {
  theme: AppTheme;
  navigationTheme: NavigationTheme;
  themeOption: ThemeOption;
  setThemeOption: (option: ThemeOption) => void;
  resolvedTheme: ResolvedThemeOption;
  /** Whether true black surfaces are used while the dark theme is active. */
  pureBlack: boolean;
  setPureBlack: (enabled: boolean) => void;
}

interface CommonColors {
  faint: string;
  subtle: string;
  line: string;
}

const commonColors: CommonColors = {
  faint: '#9898A20A',
  subtle: '#9898A21F',
  line: '#2B2B2B',

};

// React Navigation only exposes four font slots. Each one maps to a specific
// Inter weight file, and the weight is pinned to normal on Android via
// `androidFontWeightOverride` so the exact file is loaded (see utils/fonts.ts).
const navigationFonts: NavigationTheme['fonts'] = {
  regular: {
    fontFamily: getFontFamily(400),
    ...(androidFontWeightOverride ?? { fontWeight: '400' }),
  },
  medium: {
    fontFamily: getFontFamily(500),
    ...(androidFontWeightOverride ?? { fontWeight: '500' }),
  },
  bold: {
    fontFamily: getFontFamily(600),
    ...(androidFontWeightOverride ?? { fontWeight: '600' }),
  },
  heavy: {
    fontFamily: getFontFamily(700),
    ...(androidFontWeightOverride ?? { fontWeight: '700' }),
  },
};

const lightColors: AppThemeColors = {
  background: '#FFFFFF',
  card: '#f6f7fb',
  text: '#0a0a0a',
  textMuted: '#737373',
  border: '#d8e0ea',
  primary: '#000000',
  notification: '#ef4444',
  secondLayer: '#e8e8e8',
  secondLayerThin: '#9898A21F',
  secondLayerThinActive: '#4D4D5A4D',
  surface: '#EBEBEB',
  ...commonColors,
};

const darkColors: AppThemeColors = {
  background: '#0a0a0a',
  card: '#0f172a',
  text: '#ffffff',
  textMuted: '#b3b3b3',
  border: '#1e293b',
  primary: '#FFFFFF',
  notification: '#f87171',
  secondLayer: '#121212',
  secondLayerThin: '#9898A21F',
  secondLayerThinActive: '#4D4D5A4D',
  surface: '#141414',
  ...commonColors,
};

// True-black variant of the dark palette: the main canvas drops to #000000 so
// OLED pixels can switch off, while raised surfaces stay just above black to
// keep layering readable.
const pureBlackColors: AppThemeColors = {
  ...darkColors,
  background: '#000000',
  card: '#000000',
  border: '#1c1c1c',
  secondLayer: '#0a0a0a',
};

const lightShadows: AppThemeShadows = {
  main: '0 4px 10px 0 rgb(0 0 0 / 40%), inset 0 1px 0 #9898A20A',
  glass: 'inset 0 1px 0 #9898A20A',
  floating: '0 8px 20px rgb(11 18 32 / 18%)',
};

const darkShadows: AppThemeShadows = {
  main: '0 4px 10px 0 rgb(0 0 0 / 40%), inset 0 1px 0 #9898A20A',
  glass: 'inset 0 1px 0 #9898A20A',
  floating: '0 10px 24px rgb(0 0 0 / 45%)',
};

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);
const THEME_OPTION_STORAGE_KEY = 'theme-option';
const PURE_BLACK_STORAGE_KEY = 'theme-pure-black';

const isThemeOption = (value: unknown): value is ThemeOption =>
  value === 'light' || value === 'dark' || value === 'system';

export const ThemeProvider = ({ children }: PropsWithChildren) => {
  const systemScheme = useColorScheme();
  const [themeOption, setThemeOption] = useState<ThemeOption>(() => {
    try {
      const storedValue = getItem<unknown>(
        STORES.SETTINGS,
        THEME_OPTION_STORAGE_KEY,
      );
      return isThemeOption(storedValue) ? storedValue : 'system';
    } catch {
      return 'system';
    }
  });
  const [pureBlack, setPureBlack] = useState<boolean>(() => {
    try {
      const storedValue = getItem<unknown>(
        STORES.SETTINGS,
        PURE_BLACK_STORAGE_KEY,
      );
      return typeof storedValue === 'boolean' ? storedValue : false;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      setItem(STORES.SETTINGS, THEME_OPTION_STORAGE_KEY, themeOption);
    } catch {
      // Storage failures should not break theme switching.
    }
  }, [themeOption]);

  useEffect(() => {
    try {
      setItem(STORES.SETTINGS, PURE_BLACK_STORAGE_KEY, pureBlack);
    } catch {
      // Storage failures should not break theme switching.
    }
  }, [pureBlack]);

  const resolvedTheme: ResolvedThemeOption =
    themeOption === 'system'
      ? systemScheme === 'dark'
        ? 'dark'
        : 'light'
      : themeOption;

  const value = useMemo<ThemeContextValue>(() => {
    const isDark = resolvedTheme === 'dark';
    const colors = isDark
      ? pureBlack
        ? pureBlackColors
        : darkColors
      : lightColors;
    const shadows = isDark ? darkShadows : lightShadows;

    const baseTheme = isDark ? NavigationDarkTheme : NavigationDefaultTheme;
    const navigationTheme: NavigationTheme = {
      ...baseTheme,
      fonts: navigationFonts,
      colors: {
        ...baseTheme.colors,
        primary: colors.primary,
        background: colors.background,
        card: colors.card,
        text: colors.text,
        border: colors.border,
        notification: colors.notification,
      },
    };

    return {
      theme: { colors, shadows },
      navigationTheme,
      themeOption,
      setThemeOption,
      resolvedTheme,
      pureBlack,
      setPureBlack,
    };
  }, [resolvedTheme, themeOption, pureBlack]);

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
};

export const useAppTheme = (): ThemeContextValue => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useAppTheme must be used within ThemeProvider');
  }

  return context;
};
