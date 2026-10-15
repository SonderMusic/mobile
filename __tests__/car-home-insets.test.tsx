import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';
import CarHomeScreen from '../src/screens/car-home';
import { SystemUi } from '../src/utils/systemUi';

jest.mock('react-native', () => ({
  Image: 'Image', Pressable: 'Pressable', StatusBar: 'StatusBar', View: 'View',
  StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: jest.fn() }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: jest.fn() }) }));
jest.mock('@react-navigation/bottom-tabs', () => ({ createBottomTabNavigator: () => ({}) }));
jest.mock('lucide-react-native', () => ({
  Battery: 'Battery', BatteryLow: 'BatteryLow', BatteryMedium: 'BatteryMedium',
  BatteryFull: 'BatteryFull', ChevronLeft: 'ChevronLeft', Wifi: 'Wifi',
  WifiOff: 'WifiOff', SignalHigh: 'SignalHigh', BluetoothConnected: 'BluetoothConnected',
  BluetoothOff: 'BluetoothOff',
}));
jest.mock('../src/components/text', () => ({ __esModule: true, default: 'AppText' }));
jest.mock('../src/screens/carhome/now-playing', () => ({ __esModule: true, default: 'NowPlaying' }));
jest.mock('../src/contexts/audio-player-context', () => ({
  useAudioPlayer: () => ({ currentSong: null, currentStationSong: null, currentStation: null }),
}));
jest.mock('../src/utils/subsonic', () => ({ __esModule: true, default: {} }));
jest.mock('../src/contexts/theme-context', () => ({
  useAppTheme: () => mockTheme,
}));
jest.mock('../src/utils/systemUi', () => ({
  SystemUi: {
    enterCarHomeUi: jest.fn(async () => true),
    exitCarHomeUi: jest.fn(async () => true),
    onBatteryLevel: () => ({ remove: jest.fn() }),
    onNetworkType: () => ({ remove: jest.fn() }),
    onBluetoothState: () => ({ remove: jest.fn() }),
  },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mockTheme = { theme: { colors: { background: '#000', text: '#fff' } } };
const InsetsContext = React.createContext<EdgeInsets>({ top: 0, right: 0, bottom: 0, left: 0 });
let renderer: ReactTestRenderer;

function harness(insets: EdgeInsets) {
  return (
    <InsetsContext.Provider value={insets}>
      <CarHomeScreen />
    </InsetsContext.Provider>
  );
}

function headerStyle(): { paddingLeft: number; paddingRight: number } {
  const backIcon = renderer.root.findByType('ChevronLeft' as React.ElementType);
  return backIcon.parent!.parent!.props.style;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useSafeAreaInsets).mockImplementation(() => React.useContext(InsetsContext));
});
afterEach(async () => { await act(async () => renderer.unmount()); });

it('updates header padding on rotation while theme colors remain unchanged', async () => {
  await act(async () => {
    renderer = create(harness({ top: 44, bottom: 24, left: 0, right: 0 }));
  });
  expect(headerStyle()).toMatchObject({ paddingLeft: 20, paddingRight: 20 });

  await act(async () => {
    renderer.update(harness({ top: 0, bottom: 0, left: 44, right: 0 }));
  });
  expect(headerStyle()).toMatchObject({ paddingLeft: 44, paddingRight: 20 });

  await act(async () => {
    renderer.update(harness({ top: 0, bottom: 0, left: 0, right: 44 }));
  });
  expect(headerStyle()).toMatchObject({ paddingLeft: 20, paddingRight: 44 });

  await act(async () => {
    renderer.update(harness({ top: 44, bottom: 24, left: 0, right: 0 }));
  });
  expect(headerStyle()).toMatchObject({ paddingLeft: 20, paddingRight: 20 });
  expect(SystemUi.enterCarHomeUi).toHaveBeenCalledTimes(1);
  expect(SystemUi.exitCarHomeUi).not.toHaveBeenCalled();
});
