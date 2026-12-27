import { DeviceEventEmitter, NativeModules } from 'react-native';
const { SystemUiModule } = NativeModules;

export type NetworkType = 'wifi' | 'cellular' | 'none';

export type BluetoothAudioDevice = {
  address: string;
  name: string;
  /** Any audio-ish profile (A2DP / LE Audio / HFP / Hearing Aid) is connected. */
  connected: boolean;
  /** A music profile (A2DP / LE Audio / Hearing Aid) is connected — the real output. */
  active: boolean;
};

export type BluetoothDevicesResult = {
  enabled: boolean;
  hasPermission: boolean;
  devices: BluetoothAudioDevice[];
};

export type ConnectBluetoothResult = {
  connected: boolean;
  /** True when we fell back to opening the system Bluetooth panel. */
  openedSettings: boolean;
};

export interface SystemUiListener {
  remove(): void;
}

const missingNativeMethodError = (method: string): string =>
  `SystemUiModule.${method}() is missing — the installed build predates this feature. ` +
  'Do a full native rebuild (pnpm android), not just a Metro reload.';

const EVENT_BATTERY = 'onSystemBatteryLevel';
const EVENT_NETWORK = 'onSystemNetworkType';
const EVENT_BLUETOOTH = 'onSystemBluetoothState';

/**
 * Fired on the JS event emitter after the user grants BLUETOOTH_CONNECT at
 * runtime — listeners (e.g. the audio player's codec re-apply) use it because
 * no Bluetooth state broadcast fires for a permission-only change.
 */
export const BLUETOOTH_PERMISSION_GRANTED_EVENT = 'SonderBluetoothPermissionGranted';

export const SystemUi = {
  enterCarHomeUi: (): Promise<boolean> => SystemUiModule.enterCarHomeUi(),
  exitCarHomeUi: (): Promise<boolean> => SystemUiModule.exitCarHomeUi(),

  // Each listener fires immediately with the current state on subscribe, then
  // on every native update (broadcast / network callback) plus a fallback
  // interval as a safety net for changes that can't be captured as events.
  onBatteryLevel: (callback: (level: number) => void): SystemUiListener => {
    const sub = DeviceEventEmitter.addListener(EVENT_BATTERY, (level: unknown) =>
      callback(Number(level)),
    );
    SystemUiModule.startBatteryUpdates();
    return {
      remove: () => {
        sub.remove();
        SystemUiModule.stopBatteryUpdates();
      },
    };
  },

  onNetworkType: (callback: (type: NetworkType) => void): SystemUiListener => {
    const sub = DeviceEventEmitter.addListener(EVENT_NETWORK, (type: unknown) =>
      callback(type as NetworkType),
    );
    SystemUiModule.startNetworkUpdates();
    return {
      remove: () => {
        sub.remove();
        SystemUiModule.stopNetworkUpdates();
      },
    };
  },

  onBluetoothState: (callback: (state: boolean) => void): SystemUiListener => {
    const sub = DeviceEventEmitter.addListener(EVENT_BLUETOOTH, (state: unknown) =>
      callback(Boolean(state)),
    );
    SystemUiModule.startBluetoothUpdates();
    return {
      remove: () => {
        sub.remove();
        SystemUiModule.stopBluetoothUpdates();
      },
    };
  },

  /** Paired Bluetooth audio devices, with connection state. */
  getBluetoothDevices: async (): Promise<BluetoothDevicesResult> => {
    if (typeof SystemUiModule?.getBluetoothDevices !== 'function') {
      throw new Error(missingNativeMethodError('getBluetoothDevices'));
    }
    return SystemUiModule.getBluetoothDevices();
  },

  /**
   * Best-effort A2DP connect to a paired device. Falls back to opening the
   * system Bluetooth panel when Android blocks the programmatic connect.
   */
  connectBluetoothDevice: async (address: string): Promise<ConnectBluetoothResult> => {
    if (typeof SystemUiModule?.connectBluetoothDevice !== 'function') {
      throw new Error(missingNativeMethodError('connectBluetoothDevice'));
    }
    return SystemUiModule.connectBluetoothDevice(address);
  },
};
