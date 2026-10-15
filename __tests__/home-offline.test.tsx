import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import NetInfo, { useNetInfo } from '@react-native-community/netinfo';
import { useSubsonic } from '../src/contexts/subsonic-context';
import { AlbumCarousel } from '../src/components/album-carousel';
import { StationCarousel } from '../src/components/station-carousel';
import { FeaturedAlbum } from '../src/components/featured-album';
import { FeaturedStation } from '../src/components/featured-station';
import HomeScreen from '../src/screens/home';

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable',
  RefreshControl: 'RefreshControl', ScrollView: 'ScrollView', View: 'View',
  StyleSheet: { create: (styles: unknown) => styles },
}));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { refresh: jest.fn() },
  useNetInfo: jest.fn(),
}));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 16 }),
}));
jest.mock('lucide-react-native', () => ({ Cog: 'Cog', Car: 'Car', WifiOff: 'WifiOff' }));
jest.mock('../src/components/text', () => ({ __esModule: true, default: 'AppText' }));
jest.mock('../src/components/common-stack-navigator', () => ({
  __esModule: true,
  default: ({ Screen }: { Screen: React.ComponentType }) => <Screen />,
}));
jest.mock('../src/contexts/theme-context', () => ({
  useAppTheme: () => ({
    resolvedTheme: 'dark',
    theme: { colors: { background: '#000', text: '#fff', textMuted: '#aaa', primary: '#0f0' } },
  }),
}));
jest.mock('../src/contexts/subsonic-context', () => ({ useSubsonic: jest.fn() }));
jest.mock('../src/contexts/app-setup-context', () => ({
  useAppSetup: () => ({ selectedCountry: 'US' }),
}));
jest.mock('../src/contexts/history-context', () => ({
  useHistory: () => ({ getRecentStations: () => [{ stationuuid: 'recent' }] }),
}));
jest.mock('../src/utils/subsonic', () => ({
  __esModule: true,
  default: { username: 'Listener' },
}));
jest.mock('../src/utils/greeting', () => ({
  getGreeting: () => 'Hello Listener', getGreeter: () => 'Welcome back',
}));
jest.mock('../src/components/album-carousel', () => ({ AlbumCarousel: jest.fn(() => null) }));
jest.mock('../src/components/station-carousel', () => ({ StationCarousel: jest.fn(() => null) }));
jest.mock('../src/components/featured-album', () => ({ FeaturedAlbum: jest.fn(() => null) }));
jest.mock('../src/components/featured-station', () => ({ FeaturedStation: jest.fn(() => null) }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
type Connectivity = { isConnected: boolean | null; isInternetReachable: boolean | null };
const online: Connectivity = { isConnected: true, isInternetReachable: true };
const disconnected: Connectivity = { isConnected: false, isInternetReachable: true };
const NetworkContext = React.createContext<Connectivity>(online);
let renderer: ReactTestRenderer;

function harness(network: Connectivity) {
  return <NetworkContext.Provider value={network}><HomeScreen /></NetworkContext.Provider>;
}

async function mount(network: Connectivity = online) {
  await act(async () => { renderer = create(harness(network)); });
}

function nodes(type: string) {
  return renderer.root.findAllByType(type as React.ElementType);
}

function retryButton() {
  return nodes('Pressable').find(node => node.props.accessibilityLabel === 'Retry')!;
}

function expectOffline() {
  expect(nodes('AppText').map(node => node.props.children)).toContain('You are offline');
  expect(nodes('WifiOff')).toHaveLength(1);
  expect(nodes('ScrollView')).toHaveLength(0);
  expect(nodes('RefreshControl')).toHaveLength(0);
  expect(nodes('Cog')).toHaveLength(0);
  expect(nodes('Car')).toHaveLength(0);
  expect(nodes('Pressable')).toHaveLength(1);
  expect(nodes('AppText').map(node => node.props.children)).not.toContain('Hello Listener');
  for (const component of [AlbumCarousel, StationCarousel, FeaturedAlbum, FeaturedStation]) {
    expect(renderer.root.findAllByType(component)).toHaveLength(0);
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(NetInfo.refresh).mockReset();
  jest.mocked(useNetInfo).mockImplementation(() => React.useContext(NetworkContext) as ReturnType<typeof useNetInfo>);
  jest.mocked(useSubsonic).mockReturnValue({
    subsonicEnabled: true, loggedIn: true, isInitialized: true, setSubsonicEnabled: jest.fn(),
  });
});

afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
  jest.useRealTimers();
});

it.each([
  [false, true], [true, false], [false, false], [false, null], [null, false],
])('mounts only the offline state when connected=%s, reachable=%s', async (isConnected, isInternetReachable) => {
  await mount({ isConnected, isInternetReachable });
  expectOffline();
  for (const component of [AlbumCarousel, StationCarousel, FeaturedAlbum, FeaturedStation]) {
    expect(component).not.toHaveBeenCalled();
  }
  expect(NetInfo.refresh).not.toHaveBeenCalled();
  expect(retryButton().props.disabled).toBe(false);
});

it('rechecks connectivity, prevents duplicate retries, and stays offline after a disconnected result', async () => {
  let finish!: (state: Awaited<ReturnType<typeof NetInfo.refresh>>) => void;
  jest.mocked(NetInfo.refresh).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await mount(disconnected);
  let pending!: Promise<void>;
  await act(async () => {
    const retry = retryButton().props.onPress;
    pending = retry();
    await retry();
  });
  expect(NetInfo.refresh).toHaveBeenCalledTimes(1);
  expect(retryButton().props.disabled).toBe(true);
  expect(retryButton().props.accessibilityState).toEqual({ disabled: true, busy: true });
  expect(nodes('ActivityIndicator')).toHaveLength(1);
  expectOffline();

  await act(async () => {
    finish(disconnected as Awaited<ReturnType<typeof NetInfo.refresh>>);
    await pending;
  });
  expectOffline();
  expect(retryButton().props.disabled).toBe(false);
  expect(retryButton().props.accessibilityState).toEqual({ disabled: false, busy: false });
  expect(nodes('ActivityIndicator')).toHaveLength(0);
  expect(FeaturedAlbum).not.toHaveBeenCalled();
  expect(StationCarousel).not.toHaveBeenCalled();
});

it('handles refresh rejection without rejecting the press handler and allows another retry', async () => {
  jest.mocked(NetInfo.refresh).mockRejectedValue(new Error('Connectivity check failed'));
  await mount(disconnected);
  await act(async () => { await expect(retryButton().props.onPress()).resolves.toBeUndefined(); });
  expectOffline();
  expect(retryButton().props.disabled).toBe(false);
  expect(nodes('ActivityIndicator')).toHaveLength(0);
  await act(async () => { await expect(retryButton().props.onPress()).resolves.toBeUndefined(); });
  expect(NetInfo.refresh).toHaveBeenCalledTimes(2);
  expectOffline();
});

it('automatically recovers on NetInfo reconnect and unmounts content if connectivity is lost again', async () => {
  await mount(disconnected);
  await act(async () => { renderer.update(harness(online)); });
  expect(nodes('WifiOff')).toHaveLength(0);
  expect(nodes('ScrollView')).toHaveLength(1);
  expect(FeaturedAlbum).toHaveBeenCalled();
  expect(AlbumCarousel).toHaveBeenCalled();
  expect(StationCarousel).toHaveBeenCalled();
  expect(NetInfo.refresh).not.toHaveBeenCalled();
  await act(async () => { renderer.update(harness({ isConnected: true, isInternetReachable: false })); });
  expectOffline();
});

it.each([[true, true], [null, null], [true, null], [null, true]])(
  'preserves online content for connected=%s, reachable=%s', async (isConnected, isInternetReachable) => {
    await mount({ isConnected, isInternetReachable });
    expect(nodes('WifiOff')).toHaveLength(0);
    expect(nodes('ScrollView')).toHaveLength(1);
    expect(nodes('Cog')).toHaveLength(1);
    expect(nodes('Car')).toHaveLength(1);
    expect(nodes('AppText').map(node => node.props.children)).toEqual(['Hello Listener', 'Welcome back']);
    expect(renderer.root.findByType(FeaturedAlbum).props.title).toBe('Featured');
    expect(renderer.root.findAllByType(AlbumCarousel)).toHaveLength(2);
    expect(renderer.root.findAllByType(StationCarousel)).toHaveLength(10);
  },
);

it('preserves radio featured content without an enabled Subsonic server', async () => {
  jest.mocked(useSubsonic).mockReturnValue({
    subsonicEnabled: false, loggedIn: false, isInitialized: true, setSubsonicEnabled: jest.fn(),
  });
  await mount();
  expect(renderer.root.findByType(FeaturedStation).props.title).toBe('Featured');
  expect(FeaturedAlbum).not.toHaveBeenCalled();
  expect(AlbumCarousel).not.toHaveBeenCalled();
});

it('preserves online pull-to-refresh remounts and its existing loading duration', async () => {
  jest.useFakeTimers();
  await mount();
  const featured = renderer.root.findByType(FeaturedAlbum);
  const carousel = renderer.root.findAllByType(StationCarousel)[0];
  const refreshControl = () => nodes('ScrollView')[0].props.refreshControl;
  expect(refreshControl().props.refreshing).toBe(false);
  await act(async () => { refreshControl().props.onRefresh(); });
  expect(refreshControl().props.refreshing).toBe(true);
  expect(renderer.root.findByType(FeaturedAlbum)).not.toBe(featured);
  expect(renderer.root.findAllByType(StationCarousel)[0]).not.toBe(carousel);
  await act(async () => { jest.advanceTimersByTime(1500); });
  expect(refreshControl().props.refreshing).toBe(false);
  expect(NetInfo.refresh).not.toHaveBeenCalled();
});
