import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { isAudioEnhancementAvailable } from '@dablulite/rn-audio-stream';
import AudioSettingsScreen from '../src/screens/settings/audio';

jest.mock('@dablulite/rn-audio-stream', () => ({
  isAudioEnhancementAvailable: jest.fn(() => true),
}));
jest.mock('../src/components/touchable-scale', () => 'Pressable');
jest.mock('../src/components/text', () => 'AppText');
jest.mock('../src/components/switch', () => ({ Switch: 'AppSwitch' }));
jest.mock('../src/utils/fonts', () => ({ getFontFamily: () => 'System' }));
jest.mock('../src/components/flyout-menu', () => ({
  useFlyout: () => ({ openFlyout: mockFlyout }),
}));
jest.mock('react-native', () => ({
  Pressable: 'Pressable', ScrollView: 'ScrollView', View: 'View',
  StyleSheet: { create: (styles: unknown) => styles },
}));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('lucide-react-native', () => ({
  Check: 'Check', ChevronLeft: 'Back', ChevronDown: 'Arrow', RefreshCw: 'Refresh',
}));
jest.mock('../src/contexts/theme-context', () => ({
  useAppTheme: () => ({ theme: { colors: {} }, resolvedTheme: 'dark' }),
}));
jest.mock('../src/utils/subsonic', () => ({
  getTranscodingInfo: () => ({ status: 'none', profiles: [] }),
  getSelectedTranscodingProfileId: () => 'original',
  onTranscodingChanged: () => () => {},
  onCredentialsChanged: () => () => {},
  hasCredentials: () => false,
}));
jest.mock('../src/contexts/audio-player-context', () => ({
  useAudioPlayer: () => mockPlayer,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mockFlyout = jest.fn();
const mockPlayer = {
  enhancementEnabled: true,
  enhancementMode: 'adaptive',
  bitPerfectEnabled: false,
  isCasting: false,
  updateSettings: jest.fn(),
  getAudioDevices: async () => [],
};

it('offers all modes, explains bypass and disables the switch without a bridge', async () => {
  let screen!: ReactTestRenderer;
  await act(async () => { screen = create(<AudioSettingsScreen />); });
  const switchProps = () =>
    screen.root.findByProps({ accessibilityLabel: 'Lossy Audio Enhancer' }).props;
  switchProps().onValueChange(false);
  expect(mockPlayer.updateSettings).toHaveBeenCalledWith({ enhancementEnabled: false });
  screen.root.findByProps({ accessibilityLabel: 'Enhancement mode, Adaptive' }).props.onPress();
  const { actions } = mockFlyout.mock.calls[0][0];
  expect(actions.map((a: { id: string }) => a.id)).toEqual([
    'adaptive', 'subtle', 'balanced', 'strong',
  ]);
  actions[2].onPress();
  expect(mockPlayer.updateSettings).toHaveBeenCalledWith({ enhancementMode: 'balanced' });
  mockPlayer.isCasting = true;
  await act(async () => screen.update(<AudioSettingsScreen />));
  expect(JSON.stringify(screen.toJSON())).toContain('Resumes when playback returns');
  mockPlayer.bitPerfectEnabled = true;
  await act(async () => screen.update(<AudioSettingsScreen />));
  expect(JSON.stringify(screen.toJSON())).toContain('Paused while Bit-Perfect');
  jest.mocked(isAudioEnhancementAvailable).mockReturnValue(false);
  await act(async () => screen.update(<AudioSettingsScreen />));
  expect(switchProps().disabled).toBe(true);
  await act(async () => screen.unmount());
});
