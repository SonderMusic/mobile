import { useCallback, useEffect, useRef, useState } from 'react';
import { DeviceEventEmitter, PermissionsAndroid, Platform } from 'react-native';
import {
  SystemUi,
  BluetoothAudioDevice,
  BLUETOOTH_PERMISSION_GRANTED_EVENT,
} from '../utils/systemUi';

export type BluetoothOutput = {
  enabled: boolean;
  devices: BluetoothAudioDevice[];
  /** BLUETOOTH_CONNECT granted (always true below Android 12). */
  hasPermission: boolean;
  /** Device carrying a music profile (A2DP / LE Audio / Hearing Aid), if any. */
  activeDevice: BluetoothAudioDevice | null;
  refresh: () => Promise<void>;
  /** Requests BLUETOOTH_CONNECT when missing; resolves true when granted. */
  requestPermission: () => Promise<boolean>;
};

/**
 * Live view of the phone's Bluetooth audio output: paired devices, which one
 * is (actively) connected, permission state, and a manual refresh. Subscribes
 * to the native Bluetooth state events and refetches names only on real
 * changes; falls back to a one-shot fetch when the native module is absent.
 */
export function useBluetoothOutput(): BluetoothOutput {
  const [enabled, setEnabled] = useState(true);
  const [devices, setDevices] = useState<BluetoothAudioDevice[]>([]);
  const [hasPermission, setHasPermission] = useState(true);
  const lastStateRef = useRef<boolean | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await SystemUi.getBluetoothDevices();
      setEnabled(res?.enabled ?? false);
      setHasPermission(res?.hasPermission ?? false);
      setDevices(res?.devices ?? []);
    } catch (e) {
      // Missing native method (app not rebuilt after native changes) or bridge
      // error — surface it instead of silently showing an empty list.
      console.warn('[useBluetoothOutput] getBluetoothDevices failed', e);
      setDevices([]);
    }
  }, []);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (Platform.OS !== 'android' || Number(Platform.Version) < 31) return true;
    try {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      );
      const granted = result === PermissionsAndroid.RESULTS.GRANTED;
      setHasPermission(granted);
      if (granted) {
        await refresh();
        // No Bluetooth state broadcast fires for a permission-only change, so
        // announce it for listeners that re-apply codec params.
        DeviceEventEmitter.emit(BLUETOOTH_PERMISSION_GRANTED_EVENT);
      }
      return granted;
    } catch (e) {
      console.warn('[useBluetoothOutput] permission request failed', e);
      return false;
    }
  }, [refresh]);

  useEffect(() => {
    let sub: { remove(): void } | null = null;
    // Fetch immediately on mount as insurance: subscribers only receive the
    // native "current state" emit from the *first* startBluetoothUpdates call
    // on older builds, so screens mounted later stayed empty until refresh.
    refresh();
    try {
      sub = SystemUi.onBluetoothState(state => {
        if (lastStateRef.current === state) return;
        lastStateRef.current = state;
        refresh();
      });
    } catch {
      // Native module unavailable — the mount fetch above is already the fallback.
    }
    return () => sub?.remove();
  }, [refresh]);

  const activeDevice = devices.find(d => d.active) ?? null;
  return { enabled, devices, hasPermission, activeDevice, refresh, requestPermission };
}
