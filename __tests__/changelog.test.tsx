import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import {
  STORES,
  getItem,
  setItem,
  getStoredAppVersion,
  setStoredAppVersion,
  checkAppVersionUpdate,
  CURRENT_APP_VERSION,
  APP_VERSION_STORAGE_KEY,
} from '../src/utils/storage';
import { loadChangelog, getReleaseForVersion } from '../src/utils/changelog';
import ChangelogScreen from '../src/screens/changelog';
import type { ChangelogData, ChangelogItemType } from '../src/types/changelog';

const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockGoBack = jest.fn();
const mockCanGoBack = jest.fn().mockReturnValue(false);

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    replace: mockReplace,
    goBack: mockGoBack,
    canGoBack: mockCanGoBack,
  }),
  useRoute: () => ({
    params: {},
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('lucide-react-native', () => ({
  ChevronLeft: 'ChevronLeft',
  Plus: 'Plus',
  RefreshCw: 'RefreshCw',
  Sparkles: 'Sparkles',
  Tag: 'Tag',
  Wrench: 'Wrench',
  X: 'X',
}));

jest.mock('../src/components/text', () => ({
  __esModule: true,
  default: ({ children, style, ...props }: any) => {
    const React = require('react');
    return React.createElement('Text', { style, ...props }, children);
  },
}));

jest.mock('../src/components/touchable-scale', () => ({
  __esModule: true,
  default: ({ children, onPress, ...props }: any) => {
    const React = require('react');
    return React.createElement('Pressable', { onPress, ...props }, children);
  },
}));

jest.mock('../src/contexts/theme-context', () => ({
  useAppTheme: () => ({
    theme: {
      colors: {
        background: '#000000',
        text: '#ffffff',
        textMuted: '#888888',
        card: '#111111',
        primary: '#3b82f6',
        secondLayerThin: '#222222',
        faint: '#333333',
      },
      shadows: {
        glass: {},
      },
    },
    resolvedTheme: 'dark',
  }),
}));

describe('App Version Tracking & Changelog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Storage Version Tracking', () => {
    it('stores and retrieves app version accurately', () => {
      setStoredAppVersion('1.0.0');
      expect(getStoredAppVersion()).toBe('1.0.0');

      setStoredAppVersion('2.1.0');
      expect(getStoredAppVersion()).toBe('2.1.0');
    });

    it('returns isUpdated false if onboarding/setup is not yet completed', () => {
      setItem(STORES.SETTINGS, 'app-setup-completed', false);
      setStoredAppVersion('0.9.0');

      const check = checkAppVersionUpdate();
      expect(check.isUpdated).toBe(false);
    });

    it('returns isUpdated true if setup is completed and stored version is missing', () => {
      setItem(STORES.SETTINGS, 'app-setup-completed', true);
      // Remove stored version
      setItem(STORES.APP_VERSION, APP_VERSION_STORAGE_KEY, null);

      const check = checkAppVersionUpdate();
      expect(check.isUpdated).toBe(true);
      expect(check.currentVersion).toBe(CURRENT_APP_VERSION);
    });

    it('returns isUpdated true if stored version is older than current app version', () => {
      setItem(STORES.SETTINGS, 'app-setup-completed', true);
      setStoredAppVersion('0.8.0');

      const check = checkAppVersionUpdate();
      expect(check.isUpdated).toBe(true);
      expect(check.previousVersion).toBe('0.8.0');
      expect(check.currentVersion).toBe(CURRENT_APP_VERSION);
    });

    it('returns isUpdated false once stored version matches current app version', () => {
      setItem(STORES.SETTINGS, 'app-setup-completed', true);
      setStoredAppVersion(CURRENT_APP_VERSION);

      const check = checkAppVersionUpdate();
      expect(check.isUpdated).toBe(false);
      expect(check.previousVersion).toBe(CURRENT_APP_VERSION);
      expect(check.currentVersion).toBe(CURRENT_APP_VERSION);
    });
  });

  describe('Changelog Data & Structure', () => {
    it('loads the bundled changelog JSON with valid releases and items', async () => {
      const data: ChangelogData = await loadChangelog();
      expect(data).toBeDefined();
      expect(Array.isArray(data.releases)).toBe(true);
      expect(data.releases.length).toBeGreaterThan(0);

      const release = data.releases[0];
      expect(release.version).toBeDefined();
      expect(release.title).toBeDefined();
      expect(Array.isArray(release.items)).toBe(true);

      const types: ChangelogItemType[] = ['Added', 'Changed', 'Fixed'];
      const foundTypes = new Set<string>();

      for (const item of release.items) {
        expect(types).toContain(item.type);
        expect(typeof item.title).toBe('string');
        expect(typeof item.description).toBe('string');
        foundTypes.add(item.type);
      }

      // Verify that all 3 requested types exist in the changelog
      expect(foundTypes.has('Added')).toBe(true);
      expect(foundTypes.has('Changed')).toBe(true);
      expect(foundTypes.has('Fixed')).toBe(true);
    });

    it('allows linking an image, title and description on changelog items and releases', async () => {
      const data = await loadChangelog();
      const release = getReleaseForVersion(data, CURRENT_APP_VERSION);
      expect(release).toBeDefined();

      // Release-level title, description, and image
      expect(release?.title).toBeDefined();
      expect(release?.description).toBeDefined();
      expect(release?.image).toBeDefined();

      // Item-level title, description, and optional image
      const itemWithImage = release?.items.find(i => Boolean(i.image));
      expect(itemWithImage).toBeDefined();
      expect(typeof itemWithImage?.title).toBe('string');
      expect(typeof itemWithImage?.description).toBe('string');
      expect(typeof itemWithImage?.image).toBe('string');
    });
  });

  describe('ChangelogScreen Component', () => {
    it('renders release items and allows continuing', async () => {
      let renderer: ReactTestRenderer;

      await act(async () => {
        renderer = create(<ChangelogScreen />);
      });

      const root = renderer!.root;
      const allTexts = root.findAllByType('Text' as any).map(t => {
        const c = t.props.children;
        return Array.isArray(c) ? c.join('') : c;
      });

      expect(allTexts).toContain('Offline Music Downloads');
      expect(allTexts).toContain('Added');
      expect(allTexts).toContain('Changed');
      expect(allTexts).toContain('Fixed');

      // Find Explore Sonder continue button and trigger press
      const pressables = root.findAllByType('Pressable' as any);
      const continueBtn = pressables.find(p => {
        const textNodes = p.findAllByType('Text' as any);
        return textNodes.some(tn => tn.props.children === 'Explore Sonder');
      });

      expect(continueBtn).toBeDefined();

      await act(async () => {
        continueBtn!.props.onPress();
      });

      expect(getStoredAppVersion()).toBe(CURRENT_APP_VERSION);
      expect(mockReplace).toHaveBeenCalledWith('Main', { screen: 'Home' });
    });
  });
});
