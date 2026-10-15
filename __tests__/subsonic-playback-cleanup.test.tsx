import React, { act } from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { SubsonicProvider, useSubsonic } from '../src/contexts/subsonic-context';
import { useAudioPlayer } from '../src/contexts/audio-player-context';
import subsonicService from '../src/utils/subsonic';
import { getItem, setItem, STORES } from '../src/utils/storage';

jest.mock('../src/contexts/audio-player-context', () => ({
  useAudioPlayer: jest.fn(),
}));
jest.mock('../src/utils/subsonic', () => ({
  __esModule: true,
  default: { onCredentialsChanged: jest.fn() },
}));
jest.mock('../src/utils/storage', () => ({
  STORES: { SETTINGS: 'settings' },
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let controls: ReturnType<typeof useSubsonic>;
let renderer: ReactTestRenderer | undefined;
let configured: boolean;
type CredentialsListener = Parameters<typeof subsonicService.onCredentialsChanged>[0];
const credentialListeners = new Set<CredentialsListener>();
const clearQueue = jest.fn();

function Consumer() {
  controls = useSubsonic();
  return null;
}

function tree() {
  return (
    <SubsonicProvider>
      <Consumer />
    </SubsonicProvider>
  );
}

async function mount() {
  await act(async () => {
    renderer = create(tree());
  });
  expect(getItem).toHaveBeenCalledWith(
    STORES.SETTINGS,
    'subsonic-enabled-preference',
  );
  expect(subsonicService.onCredentialsChanged).toHaveBeenCalledTimes(1);
}

async function emitCredentials(nextConfigured: boolean) {
  await act(async () => {
    configured = nextConfigured;
    credentialListeners.forEach(listener => listener({ configured }));
  });
}

async function setEnabled(enabled: boolean) {
  await act(async () => {
    controls.setSubsonicEnabled(enabled);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  credentialListeners.clear();
  configured = true;
  jest.mocked(getItem).mockReturnValue(true);
  jest.mocked(useAudioPlayer).mockReturnValue({
    clearQueue,
  } as unknown as ReturnType<typeof useAudioPlayer>);
  jest.mocked(subsonicService.onCredentialsChanged).mockImplementation(listener => {
    credentialListeners.add(listener);
    listener({ configured });
    return () => {
      credentialListeners.delete(listener);
    };
  });
});

afterEach(async () => {
  await act(async () => {
    renderer?.unmount();
  });
  renderer = undefined;
  expect(credentialListeners.size).toBe(0);
});

it('clears the queue once when disabling Subsonic after logging in', async () => {
  await mount();
  expect(controls).toMatchObject({
    isInitialized: true,
    subsonicEnabled: true,
    loggedIn: true,
  });
  expect(clearQueue).not.toHaveBeenCalled();

  await setEnabled(false);

  expect(controls.subsonicEnabled).toBe(false);
  expect(setItem).toHaveBeenCalledWith(
    STORES.SETTINGS,
    'subsonic-enabled-preference',
    false,
  );
  expect(clearQueue).toHaveBeenCalledTimes(1);
});

it('clears the queue once on logout when Subsonic is enabled and configured', async () => {
  await mount();
  expect(clearQueue).not.toHaveBeenCalled();

  await emitCredentials(false);

  expect(controls).toMatchObject({ subsonicEnabled: true, loggedIn: false });
  expect(clearQueue).toHaveBeenCalledTimes(1);
});

it('does not clear the queue on an initial mount without credentials', async () => {
  configured = false;
  await mount();

  expect(controls).toMatchObject({
    isInitialized: true,
    subsonicEnabled: true,
    loggedIn: false,
  });
  expect(clearQueue).not.toHaveBeenCalled();
});

it.each([true, false])(
  'does not clear the queue when startup is disabled and configured is %s',
  async initiallyConfigured => {
    configured = initiallyConfigured;
    jest.mocked(getItem).mockReturnValue(false);
    await mount();

    expect(controls).toMatchObject({
      isInitialized: true,
      subsonicEnabled: false,
      loggedIn: initiallyConfigured,
    });
    expect(clearQueue).not.toHaveBeenCalled();
  },
);

it('does not treat delayed loading of a disabled preference as becoming unavailable', async () => {
  let resolvePreference!: (enabled: boolean) => void;
  jest.mocked(getItem).mockReturnValueOnce(
    new Promise<boolean>(resolve => {
      resolvePreference = resolve;
    }),
  );
  await mount();
  expect(controls).toMatchObject({
    isInitialized: false,
    subsonicEnabled: true,
    loggedIn: true,
  });
  expect(clearQueue).not.toHaveBeenCalled();

  await act(async () => {
    resolvePreference(false);
  });

  expect(controls).toMatchObject({ isInitialized: true, subsonicEnabled: false });
  expect(clearQueue).not.toHaveBeenCalled();
});

it('does not clear the queue when logging in with Subsonic enabled', async () => {
  configured = false;
  await mount();
  await emitCredentials(true);

  expect(controls).toMatchObject({ subsonicEnabled: true, loggedIn: true });
  expect(clearQueue).not.toHaveBeenCalled();
});

it('does not clear the queue when enabling Subsonic with credentials configured', async () => {
  jest.mocked(getItem).mockReturnValue(false);
  await mount();
  await setEnabled(true);

  expect(controls).toMatchObject({ subsonicEnabled: true, loggedIn: true });
  expect(clearQueue).not.toHaveBeenCalled();
});

it('does not repeatedly clear the queue during unavailable updates and rerenders', async () => {
  await mount();
  await setEnabled(false);
  expect(clearQueue).toHaveBeenCalledTimes(1);

  await emitCredentials(false);
  await emitCredentials(false);
  await setEnabled(false);
  await act(async () => {
    renderer!.update(tree());
  });
  await setEnabled(true);
  await act(async () => {
    renderer!.update(tree());
  });

  expect(controls).toMatchObject({ subsonicEnabled: true, loggedIn: false });
  expect(clearQueue).toHaveBeenCalledTimes(1);
});
