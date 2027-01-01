import { useCallback, useEffect, useState, useRef } from 'react';
import {
  Alert,
  AppState,
  DeviceEventEmitter,
  Linking,
  NativeModules,
  Platform,
} from 'react-native';
import { AudioOutput, describeSnapshot } from '../utils/audioOutputs';
import { SystemUi } from '../utils/systemUi';
import { useBluetoothOutput } from './useBluetoothOutput';

const native = NativeModules.AudioOutputs;

async function openSwitcher() {
  try {
    if (native?.openSwitcher) await native.openSwitcher();
    else await Linking.sendIntent('android.settings.SOUND_SETTINGS');
  } catch {
    Alert.alert(
      'Audio output',
      'Open Android sound settings to change devices.',
    );
  }
}

export function useAudioOutputs(enabled: boolean) {
  const bluetooth = useBluetoothOutput();
  const [{ routes, current }, setSnapshot] = useState(() =>
    describeSnapshot([]),
  );
  const pending = useRef<((route?: AudioOutput | null) => void) | null>(null);
  const refresh = useCallback(async () => {
    if (!native || !enabled) return;
    try {
      const next = describeSnapshot(await native.snapshot());
      setSnapshot(next);
      pending.current?.(next.current);
    } catch (error) {
      console.warn('Unable to read audio outputs', error);
    }
  }, [enabled]);

  const { refresh: refreshBluetooth, hasPermission } = bluetooth;
  useEffect(() => {
    if (hasPermission) refresh();
  }, [hasPermission, refresh]);
  useEffect(() => {
    if (!enabled || !native) return;
    const update = () => {
      refresh();
      refreshBluetooth();
    };
    const changes = DeviceEventEmitter.addListener(
      'SonderOutputsChanged',
      update,
    );
    const connections = SystemUi.onBluetoothState(refresh);
    const focus = AppState.addEventListener('change', state => {
      if (state === 'active') update();
    });
    native.watch(true);
    refresh();
    return () => {
      changes.remove();
      connections.remove();
      focus.remove();
      pending.current?.(null);
      native.watch(false);
    };
  }, [enabled, refresh, refreshBluetooth]);

  return {
    routes,
    current,
    select: async (target: AudioOutput, casting: boolean) => {
      if (current?.id === target.id) return true;
      if (!native?.select) {
        await openSwitcher();
        return false;
      }
      // The system picker may be dismissed. Wait for a real route change before stopping Cast.
      let direct = await native.select(target.kind, target.name);
      if (!direct && !casting) return false;
      return new Promise<boolean>(resolve => {
        const finish = (ok: boolean) => {
          clearTimeout(timeout);
          pending.current = null;
          resolve(ok);
        };
        let timeout = setTimeout(
          () => {
            if (!direct) return finish(false);
            direct = false;
            timeout = setTimeout(() => finish(false), 15000);
            native.openSwitcher().catch(() => {
              finish(false);
              Alert.alert('Could not switch output');
            });
          },
          direct ? 4000 : 15000,
        );
        pending.current = route => {
          if (route === null) return finish(false);
          if (!route) return;
          if (
            route.id === target.id ||
            (target.address && target.address === route.address)
          )
            finish(true);
          else if (!direct && route.id !== current?.id) finish(true);
        };
        refresh();
      });
    },
    bluetooth,
    refresh,
    switcherLabel:
      native?.openSwitcher && Number(Platform.Version) >= 30
        ? 'Choose audio output'
        : 'Sound settings',
    openSwitcher,
  };
}
