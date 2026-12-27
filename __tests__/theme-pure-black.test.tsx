import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useColorScheme } from 'react-native';
import {
  ThemeProvider,
  useAppTheme,
} from '../src/contexts/theme-context';
import { getItem, setItem } from '../src/utils/storage';

jest.mock('react-native', () => ({
  useColorScheme: jest.fn(),
}));
jest.mock('@react-navigation/native', () => ({
  DarkTheme: { colors: {}, fonts: {} },
  DefaultTheme: { colors: {}, fonts: {} },
}));
jest.mock('../src/utils/fonts', () => ({
  getFontFamily: () => 'Inter',
  androidFontWeightOverride: null,
}));
jest.mock('../src/utils/storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  STORES: { SETTINGS: 'settings' },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Captured = ReturnType<typeof useAppTheme>;

let captured: Captured;

function Probe() {
  captured = useAppTheme();
  return null;
}

let renderer: ReactTestRenderer;

async function mount(pureBlackStored: boolean | null = null) {
  jest.mocked(getItem).mockImplementation((_store, key) =>
    key === 'theme-pure-black' ? pureBlackStored : null,
  );
  jest.mocked(useColorScheme).mockReturnValue('dark');
  await act(() => {
    renderer = create(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useColorScheme).mockReturnValue('dark');
});

afterEach(async () => {
  if (renderer) await act(() => renderer.unmount());
});

it('keeps the standard dark palette when pure black is off', async () => {
  await mount(false);

  expect(captured.pureBlack).toBe(false);
  expect(captured.theme.colors.background).toBe('#0a0a0a');
  expect(captured.theme.colors.card).toBe('#0f172a');
});

it('restores pure black from storage and applies true black surfaces', async () => {
  await mount(true);

  expect(captured.pureBlack).toBe(true);
  expect(captured.theme.colors.background).toBe('#000000');
  expect(captured.theme.colors.card).toBe('#000000');
  expect(captured.theme.colors.secondLayer).toBe('#0a0a0a');
});

it('only applies pure black while the dark theme is resolved', async () => {
  await mount(null);

  await act(() => captured.setPureBlack(true));
  expect(captured.theme.colors.background).toBe('#000000');
  expect(jest.mocked(setItem)).toHaveBeenCalledWith(
    'settings',
    'theme-pure-black',
    true,
  );

  await act(() => captured.setThemeOption('light'));
  expect(captured.theme.colors.background).toBe('#FFFFFF');
  expect(captured.theme.colors.card).toBe('#f6f7fb');

  await act(() => captured.setThemeOption('dark'));
  expect(captured.theme.colors.background).toBe('#000000');
});
