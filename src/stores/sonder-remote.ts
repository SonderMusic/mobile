import { create } from 'zustand';
import { AppState } from 'react-native';
import { getItem, setItem, STORES } from '../utils/storage';
import { Alert } from '../components/custom-alert-api';

type Desktop = { origin: string; token: string; guest: boolean; name: string };
export type RemoteTrack = { name: string; artist: string };
export type Snapshot = {
  now: string;
  paused: boolean;
  casting: boolean;
  position_ms: number;
  queue: (RemoteTrack & { playing: boolean })[];
  history: RemoteTrack[];
  devices: string[];
  device: string;
  volume: number;
  muted: boolean;
};
type Session = { desktop: Desktop; state: Snapshot };
const key = 'sonder-remote';
export const useRemote = create<{
  desktops: Desktop[];
  session: Session | null;
  connecting: string | null;
}>(() => ({
  desktops: getItem<Desktop[]>(STORES.SETTINGS, key) ?? [],
  session: null,
  connecting: null,
}));

export function parseInvite(input: string) {
  const match =
    /^http:\/\/((?:\d{1,3}\.){3}\d{1,3}):([1-9]\d{0,4})\/#([a-f0-9]{48})$/.exec(
      input.trim(),
    );
  if (match) {
    const [, ip, port, token] = match;
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (
      parts.join('.') === ip &&
      parts.every(n => n < 256) &&
      Number(port) <= 65535 &&
      (a === 10 ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168))
    ) {
      return { origin: 'http://' + ip + ':' + port, token, ip };
    }
  }
  throw new Error(
    'Scan a Sonder Remote code from a desktop on your local network.',
  );
}

class Expired extends Error {}
async function request(
  { origin, token }: Pick<Desktop, 'origin' | 'token'>,
  command: string,
) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(origin + '/remote', {
      method: 'POST',
      headers: {
        Origin: origin,
        Authorization: 'Bearer ' + token,
        'X-Command': command,
      },
      signal: controller.signal,
    });
    if (response.status === 403)
      throw new Expired('Session ended. Scan a new code on the desktop.');
    if (response.status === 409)
      throw new Error('Playback is controlled on the desktop while casting.');
    if (response.status === 429)
      throw new Error('Desktop busy. Try again shortly.');
    if (!response.ok) throw new Error('Desktop rejected the request.');
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}
function save(desktops: Desktop[]) {
  setItem(STORES.SETTINGS, key, desktops);
  useRemote.setState({ desktops });
}
export async function pair(input: string, name: string) {
  const invite = parseInvite(input);
  const { token, guest } = await request(invite, 'pair');
  if (
    typeof token !== 'string' ||
    !/^[a-f0-9]{48}$/.test(token) ||
    typeof guest !== 'boolean'
  )
    throw new Error('Invalid desktop response.');
  const desktop = {
    origin: invite.origin,
    token,
    guest,
    name: name.trim() || invite.ip,
  };
  save([
    ...useRemote.getState().desktops.filter(d => d.origin !== desktop.origin),
    desktop,
  ]);
  if (useRemote.getState().session?.desktop.origin === desktop.origin)
    disconnect();
}
export function forget(desktop: Desktop) {
  const { session, desktops, connecting } = useRemote.getState();
  if (session?.desktop === desktop || connecting === desktop.origin)
    disconnect();
  save(desktops.filter(d => d !== desktop));
}

export function currentTrack(state: Snapshot): RemoteTrack | null {
  if (!state.now) return null;
  const row = state.queue.find(t => t.playing);
  if (row) return row;
  const [artist, ...title] = state.now.split(' — ');
  return {
    artist: title.length ? artist : '',
    name: title.join(' — ') || state.now,
  };
}
async function snapshot(desktop: Desktop): Promise<Snapshot> {
  const {
    now,
    paused,
    casting,
    position_ms,
    queue,
    history,
    devices,
    device,
    volume,
    muted,
  } = await request(desktop, 'state');
  const validTrack = (t: RemoteTrack) =>
    t && typeof t.name === 'string' && typeof t.artist === 'string';
  if (
    typeof now !== 'string' ||
    typeof paused !== 'boolean' ||
    typeof casting !== 'boolean' ||
    !Number.isFinite(position_ms) ||
    !Array.isArray(queue) ||
    !queue.every(t => validTrack(t) && typeof t.playing === 'boolean') ||
    !Array.isArray(history) ||
    !history.every(validTrack) ||
    !Array.isArray(devices) ||
    !devices.every(d => typeof d === 'string') ||
    typeof device !== 'string' ||
    typeof muted !== 'boolean' ||
    !Number.isFinite(volume)
  )
    throw new Error('Invalid desktop state.');
  return {
    now,
    paused,
    casting,
    position_ms,
    queue,
    history,
    devices,
    device,
    volume,
    muted,
  };
}
let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
export function disconnect() {
  generation++;
  clearTimeout(timer);
  useRemote.setState({ session: null, connecting: null });
}
function report(error: unknown) {
  Alert.alert(
    'Sonder Remote',
    error instanceof Expired
      ? error.message
      : 'Cannot reach the desktop. Check Sonder and your Wi-Fi, or scan a new code.',
  );
}
export async function connect(desktop: Desktop) {
  disconnect();
  const id = generation;
  useRemote.setState({ connecting: desktop.origin });
  async function refresh(initial = false) {
    if (id !== generation) return;
    try {
      if (initial || AppState.currentState === 'active') {
        const state = await snapshot(desktop);
        if (id !== generation) return;

        useRemote.setState({ session: { desktop, state }, connecting: null });
      }
      timer = setTimeout(() => refresh(), 1200);
    } catch (error) {
      if (id !== generation) return;
      disconnect();
      if (error instanceof Expired) forget(desktop);
      report(error);
    }
  }
  await refresh(true);
}
export async function sendRemote(command: string) {
  const session = useRemote.getState().session;
  if (!session || session.desktop.guest) return;
  const id = generation;
  try {
    await request(session.desktop, command);
  } catch (error) {
    if (id !== generation) return;
    if (error instanceof Expired) {
      forget(session.desktop);
      report(error);
    } else
      Alert.alert(
        'Sonder Remote',
        error instanceof Error ? error.message : 'Command failed.',
      );
  }
}
