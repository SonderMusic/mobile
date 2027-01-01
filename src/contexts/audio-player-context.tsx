import { Station } from 'radio-browser-api';
import {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
} from 'react';
import {
  type AudioPlayer,
  type RepeatMode,
  type Track,
  type CastDevice,
  type CastState,
} from '@dablulite/rn-audio-stream';
import TrackPlayer from 'react-native-track-player';
import { Alert, AppState, DeviceEventEmitter } from 'react-native';
import RNFS from 'react-native-fs';
import NetInfo from '@react-native-community/netinfo';
import { useOfflineDownloadStore } from '../stores/offline-downloads-store';
import { toLocalImageUri } from '../utils/offline-paths';
import { getLocalArtworkUri, isLocalSong } from '../utils/local-media';
import { SubsonicSong } from '../types/subsonic';
import {
  resolveDataSaverTranscodingProfile,
  type TranscodingProfile,
} from '../types/transcoding';
import subsonicService from '../utils/subsonic';
import { getItem, setItem, STORES } from '../utils/storage';
import {
  AlbumArtResult,
  fetchTrackDataCached,
  TrackInfo,
} from '../utils/lyrics';
import { BtCodec, getSongCodecParams } from '../utils/btCodec';
import { SystemUi, BLUETOOTH_PERMISSION_GRANTED_EVENT } from '../utils/systemUi';
import {
  enhancementOptions,
  readEnhancementSettings,
  saveEnhancementSettings,
  type EnhancementSettings,
} from '../utils/audioEnhancement';
import { UsbAudio, getSongUsbParams } from '../utils/usbAudio';
import {
  generateAutoplayQueue,
} from '../utils/autoplay';

function isTranscodedStreamUrl(url: string): boolean {
  return /[?&]format=(?!raw(?:&|$))/.test(url);
}

interface AudioDevice {
  id: string;
  name: string;
}

interface AudioPlayerState extends EnhancementSettings {
  repeat: RepeatMode;
  volume: number;
  shuffle: boolean;
  gaplessEnabled: boolean;
  exclusiveEnabled: boolean;
  autoplayEnabled: boolean;
  dataSaverEnabled: boolean;
  audioDevice: string | null;
}

type StationPlayHistoryItem =
  | {
      type: 'song';
      track: TrackInfo;
      albumArt: AlbumArtResult;
    }
  | {
      type: 'intermission';
    };

interface AudioPlayerContextType extends EnhancementSettings {
  // State
  isPlaying: boolean;
  currentStation: Station | null;
  currentStationSong: { track: TrackInfo; albumArt: AlbumArtResult } | null;
  stationPlayHistory: StationPlayHistoryItem[];
  currentSong: SubsonicSong | null;
  currentSongId: string | null;
  queue: SubsonicSong[];
  shuffle: boolean;
  repeat: RepeatMode;
  duration: number;
  currentTime: number;
  isSeekable: boolean;
  isLoading: boolean;
  error: string | null;
  transcodingError: string | null;
  transcodingRetryAvailable: boolean;
  retryCurrentTrackOriginal: () => Promise<boolean>;

  // Settings
  gaplessEnabled: boolean;
  exclusiveEnabled: boolean;
  autoplayEnabled: boolean;
  dataSaverEnabled: boolean;
  audioDevice: string | null;

  // Controls
  play: (station: Station) => void;
  playSong: (songs: SubsonicSong[], index: number) => void;
  shufflePlay: (songs: SubsonicSong[]) => void;
  playFromQueue: (songId: string) => void;
  pause: () => void;
  stop: () => void;
  resume: () => Promise<void>;
  seek: (time: number) => void;
  updateSettings: (settings: Partial<AudioPlayerState>) => Promise<void>;
  getAudioDevices: () => Promise<AudioDevice[]>;
  refreshDevices: () => Promise<void>;
  onSongEnded: (callback: () => void) => () => void;
  onDevicesChanged: (callback: (devices: AudioDevice[]) => void) => () => void;

  // Queue Controls
  addToQueue: (song: SubsonicSong) => void;
  queueNext: (song: SubsonicSong) => void;
  clearQueue: () => void;
  removeFromQueue: (songId: string) => void;
  toggleShuffle: () => void;
  setRepeat: (mode: RepeatMode) => void;
  playNext: () => void;
  playPrevious: () => void;

  // Cast
  castDevices: CastDevice[];
  castState: CastState | null;
  connectedCastDevice: CastDevice | null;
  isCasting: boolean;
  castStartSession: (deviceId: string) => Promise<boolean>;
  castEndSession: (stopCasting?: boolean) => Promise<void>;
}

const AudioPlayerContext = createContext<AudioPlayerContextType | undefined>(
  undefined,
);

interface AudioPlayerProviderProps {
  children: React.ReactNode;
}

const QUEUE_STORAGE_KEY = 'audio-player-queue';
const SHUFFLED_QUEUE_STORAGE_KEY = 'audio-player-shuffled-queue';
const SHUFFLE_STORAGE_KEY = 'audio-player-shuffle';
const CURRENT_SONG_ID_STORAGE_KEY = 'audio-player-current-song-id';
const IS_PLAYING_STORAGE_KEY = 'audio-player-is-playing';
const GAPLESS_STORAGE_KEY = 'audio-player-gapless';
const EXCLUSIVE_STORAGE_KEY = 'audio-player-exclusive';
const AUDIO_DEVICE_STORAGE_KEY = 'audio-player-device';
const AUTOPLAY_STORAGE_KEY = 'audio-player-autoplay';
const DATA_SAVER_STORAGE_KEY = 'audio-player-data-saver';
const DEFAULT_PLAYER_REPEAT: RepeatMode = 'off';
const DEFAULT_PLAYER_GAPLESS = false;
const DEFAULT_PLAYER_AUTOPLAY = true;
// When the number of upcoming (unplayed) tracks drops to this many or fewer,
// proactively fetch and append the next batch of recommendations. Keeping the
// native queue stocked ahead of time means background playback never runs dry
// waiting for JS to fill the queue at the exact moment of exhaustion (JS
// timers are frozen on Android while backgrounded, and iOS can suspend JS).
const AUTOPLAY_TOP_UP_THRESHOLD = 3;

// ─── Singleton player management ─────────────────────────────────────────────
//
// We keep ONE AudioPlayer alive for the lifetime of the JS bundle. The key
// insight is that we must distinguish between two things:
//
//   1. The *player itself* — should survive across provider re-mounts so that
//      audio never cuts out mid-song due to a minor UI crash.
//   2. The *React listeners* on that player — must be torn down and re-attached
//      on every provider mount, because the old closure refs are dead after a
//      remount and will never trigger a setState on the new component instance.
//
// The bug in the original code: `attachPlayerListeners` had an early-return
// guard (`if (unsubscribeStateChangeRef.current) return`) that prevented
// re-attachment after a crash-triggered remount, leaving the new provider
// instance with no live subscriptions.

import { getOrCreatePlayer, subscribeCastDevices, subscribeCastSessionEnd, subscribeCastSessionStart, subscribeCastState } from './audio-player-bootstrap';

// ─── Provider ─────────────────────────────────────────────────────────────────

const useAudioPlayerProvider: React.FC<AudioPlayerProviderProps> = ({
  children,
}) => {
  // We store the player in a ref so we never need it as a reactive dependency.
  // The ref is populated once during init and never changes for the lifetime of
  // this provider instance.
  const playerRef = useRef<AudioPlayer | null>(null);
  const songMapRef = useRef<Map<string, SubsonicSong>>(new Map());
  const lastAppliedCodecRef = useRef<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentStation, setCurrentStation] = useState<Station | null>(null);
  const [currentStationSong, setCurrentStationSong] = useState<{
    track: TrackInfo;
    albumArt: AlbumArtResult;
  } | null>(null);
  const [stationPlayHistory, setStationPlayHistory] = useState<
    StationPlayHistoryItem[]
  >([]);
  const [currentSong, setCurrentSong] = useState<SubsonicSong | null>(null);
  const [currentSongId, setCurrentSongId] = useState<string | null>(null);
  const [originalQueue, setOriginalQueue] = useState<SubsonicSong[]>([]);
  const [shuffledQueue, setShuffledQueue] = useState<SubsonicSong[]>([]);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeatState] = useState<RepeatMode>(DEFAULT_PLAYER_REPEAT);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [transcodingError, setTranscodingError] = useState<string | null>(null);
  const [transcodingRetryAvailable, setTranscodingRetryAvailable] = useState(false);
  const transcodingErrorTrackIdRef = useRef<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isSeekable, setIsSeekable] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);

  // Settings
  const [gaplessEnabled, setGaplessEnabled] = useState(DEFAULT_PLAYER_GAPLESS);
  const [exclusiveEnabled, setExclusiveEnabled] = useState(false);
  const [enhancement, setEnhancement] = useState(readEnhancementSettings);
  const enhancementRef = useRef(enhancement);
  const [autoplayEnabled, setAutoplayEnabled] = useState(DEFAULT_PLAYER_AUTOPLAY);
  const [dataSaverEnabled, setDataSaverEnabled] = useState(true);
  const [isMeteredConnection, setIsMeteredConnection] = useState(false);
  const [audioDevice, setAudioDevice] = useState<string | null>(null);

  const [castDevices, setCastDevices] = useState<CastDevice[]>([]);
  const [castState, setCastState] = useState<CastState | null>(null);
  const [connectedCastDevice, setConnectedCastDevice] = useState<CastDevice | null>(null);
  const [isCasting, setIsCasting] = useState(false);

  const onSongEndedCallbacks = useRef<Set<() => void>>(new Set());

  // Autoplay coordination refs. `maybeTopUpAutoplayRef` always points at the
  // latest top-up callback so listeners registered once per mount (player
  // events, AppState) never call a stale closure. `autoplayInFlightRef`
  // serialises recommendation fetches; `pendingQueueAdvanceRef` records a
  // queue-end that arrived while a fetch was still running so playback can
  // resume as soon as the append finishes.
  const maybeTopUpAutoplayRef = useRef<
    ((resumeAfterSuspend?: boolean) => Promise<void>) | null
  >(null);
  const autoplayInFlightRef = useRef(false);
  const pendingQueueAdvanceRef = useRef(false);

  const cleanupRef = useRef<(() => void) | null>(null);
  const stationSongPollingIntervalRef = useRef<ReturnType<
    typeof setInterval
  > | null>(null);
  const stationPlayHistoryLastEntryRef = useRef<
    `song:${string}` | 'intermission' | null
  >(null);
  const queueMutationLockRef = useRef<Promise<void>>(Promise.resolve());
  const runQueueMutation = useCallback(async (work: () => Promise<void>) => {
    const next = queueMutationLockRef.current.then(work);
    queueMutationLockRef.current = next.catch(() => undefined);
    return next;
  }, []);

  const runQueueMutationSync = useCallback((work: () => void) => {
    const next = queueMutationLockRef.current.then(() => {
      work();
    });
    queueMutationLockRef.current = next.catch(() => undefined);
  }, []);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(network => {
      setIsMeteredConnection(
        network.type === 'cellular' ||
          ('isConnectionExpensive' in network && network.isConnectionExpensive === true),
      );
    });
    return unsubscribe;
  }, []);

  // ── Helpers ────────────────────────────────────────────────────────────────

  const getPlaybackTranscodingProfile = useCallback((): TranscodingProfile | null => {
    const selectedProfile = subsonicService.getSelectedTranscodingProfile();
    if (!dataSaverEnabled || !isMeteredConnection) return selectedProfile;

    return resolveDataSaverTranscodingProfile(
      subsonicService.getTranscodingInfo().profiles,
      selectedProfile,
    );
  }, [dataSaverEnabled, isMeteredConnection]);

  const toSongTrack = useCallback(async (song: SubsonicSong, offline: boolean): Promise<Track | null> => {
    // Local files are played straight from the picked folder – no downloads,
    // no server, and no stream URL needed.
    if (song.localFileUri) {
      return {
        id: song.id,
        url: song.localFileUri,
        title: song.title,
        artist: song.artist,
        album: song.album,
        duration: song.duration,
        artwork: getLocalArtworkUri(song) ?? undefined,
      };
    }

    // Check if song has been downloaded offline
    const downloadedSong = useOfflineDownloadStore.getState().getSong(song.id);
    if (downloadedSong?.status === 'completed' && downloadedSong.filePath) {
      try {
        const fileExists = await RNFS.exists(downloadedSong.filePath);
        if (fileExists) {
          let artworkUri: string | undefined = undefined;
          if (downloadedSong.artworkPath) {
            const artExists = await RNFS.exists(downloadedSong.artworkPath);
            if (artExists) {
              artworkUri = toLocalImageUri(downloadedSong.artworkPath) ?? undefined;
            }
          }
          if (!artworkUri && song.coverArt) {
            artworkUri = subsonicService.getCoverArtUrl(song.coverArt) ?? undefined;
          }

          const localUrl = toLocalImageUri(downloadedSong.filePath) ?? downloadedSong.filePath;
          return {
            id: song.id,
            url: localUrl,
            metadata: !offline ? {
              castUrl: subsonicService.generateStreamUrl(song.id, getPlaybackTranscodingProfile()),
              castArtwork: song.coverArt ? subsonicService.getCoverArtUrl(song.coverArt) : undefined,
            } : undefined,
            title: song.title,
            artist: song.artist,
            album: song.album,
            duration: song.duration,
            artwork: artworkUri,
          };
        }
      } catch (e) {
        console.warn('[AudioPlayer] Error checking local file:', e);
      }
    }

    if (offline) return null;
    const streamUrl = subsonicService.generateStreamUrl(
      song.id,
      getPlaybackTranscodingProfile(),
    );
    if (!streamUrl) return null;
    return {
      id: song.id,
      url: streamUrl,
      title: song.title,
      artist: song.artist,
      album: song.album,
      duration: song.duration,
      artwork: song.coverArt
        ? subsonicService.getCoverArtUrl(song.coverArt) ?? undefined
        : undefined,
    };
  }, [getPlaybackTranscodingProfile]);

  const shuffleArray = useCallback(<T,>(array: T[]): T[] => {
    const copy = [...array];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }, []);

  const buildPlayQueue = useCallback(
    (songs: SubsonicSong[], index: number, shuffleEnabled: boolean) => {
      if (index < 0 || index >= songs.length) return [];
      const selected = songs[index];
      if (!shuffleEnabled) {
        if (index === 0) return songs;
        return [...songs.slice(index), ...songs.slice(0, index)];
      }

      const rest = songs.filter((_, songIndex) => songIndex !== index);
      return [selected, ...shuffleArray(rest)];
    },
    [shuffleArray],
  );

  type PlayableTrack = { song: SubsonicSong; track: Track };

  const buildPlayableQueue = useCallback(
    async (songs: SubsonicSong[]): Promise<PlayableTrack[]> => {
      const network = await NetInfo.fetch().catch(() => null);
      const offline = network?.isConnected === false || network?.isInternetReachable === false;
      const playable: PlayableTrack[] = [];
      for (const song of songs) {
        songMapRef.current.set(song.id, song);
        const track = await toSongTrack(song, offline);
        if (track) playable.push({ song, track });
      }
      return playable;
    },
    [toSongTrack],
  );

  const validateSelectedTranscode = useCallback(
    async (playable: PlayableTrack[], index: number): Promise<void> => {
      const item = playable[index];
      const profile = getPlaybackTranscodingProfile();
      if (!item || !profile || item.song.localFileUri) return;

      const validation = await subsonicService.validateTranscodingStream(
        item.song.id,
        profile,
      );
      if (validation.valid) return;

      const originalUrl = subsonicService.generateStreamUrl(item.song.id, null);
      if (!originalUrl) return;
      playable[index] = { ...item, track: { ...item.track, url: originalUrl } };
      transcodingErrorTrackIdRef.current = item.song.id;
      setTranscodingRetryAvailable(false);
      setTranscodingError(
        `Couldn’t play ${profile.format} at the selected quality. Using Original for this track. ${validation.message ?? ''}`.trim(),
      );
    },
    [getPlaybackTranscodingProfile],
  );

  const resolveQueueIndex = useCallback(
    (playable: PlayableTrack[], songId?: string | null): number => {
      if (!songId) return 0;
      const index = playable.findIndex(item => item.song.id === songId);
      return index >= 0 ? index : 0;
    },
    [],
  );

  const retryCurrentTrackOriginal = useCallback(async (): Promise<boolean> => {
    const player = playerRef.current;
    if (!player || !subsonicService.getSelectedTranscodingProfile()) return false;
    const state = player.state;
    const currentTrack = state.currentTrack;
    const song = currentTrack ? songMapRef.current.get(currentTrack.id) : null;
    if (
      !currentTrack ||
      !song ||
      song.localFileUri ||
      !isTranscodedStreamUrl(currentTrack.url)
    ) return false;

    const originalUrl = subsonicService.generateStreamUrl(song.id, null);
    const index = state.queue.findIndex(track => track.id === currentTrack.id);
    if (!originalUrl || index < 0) return false;

    const queue = state.queue.map((track, trackIndex) =>
      trackIndex === index ? { ...track, url: originalUrl } : track,
    );
    await player.setQueue(queue, index, true);
    if (state.position > 0) await player.seek(state.position);
    await player.play();
    setError(null);
    setTranscodingError(null);
    setTranscodingRetryAvailable(false);
    transcodingErrorTrackIdRef.current = null;
    return true;
  }, []);

  const warmCache = useCallback((_songId: string) => {
    // No-op — caching disabled. rn-audio-stream will handle prefetch/caching natively.
  }, []);

  // ── Output format (Bluetooth codec / USB bit-perfect) ─────────────────────
  //
  // Single place that pushes a song's sample rate / bit depth to the active
  // output. Dedupe is keyed on the FORMAT, not the track: tapping another
  // 44.1/16 song must not renegotiate the codec, while any real format change
  // (hi-res after CD-quality) applies immediately from playSong instead of
  // waiting for an incidental stateChange event to notice it.
  const applyOutputParamsForSong = useCallback(
    (song?: SubsonicSong | null, nextSong?: SubsonicSong | null) => {
      const currentCodecParams = getSongCodecParams({
        sampleRate: song?.samplingRate,
        bitDepth: song?.bitDepth,
      });
      const nextCodecParams = getSongCodecParams({
        sampleRate: nextSong?.samplingRate,
        bitDepth: nextSong?.bitDepth,
      });
      const targetParams = currentCodecParams ?? nextCodecParams;
      if (!targetParams) return;

      const applyKey = `${targetParams.sampleRate}:${targetParams.bitDepth}`;
      if (lastAppliedCodecRef.current === applyKey) return;
      lastAppliedCodecRef.current = applyKey;

      BtCodec.applyPreferredParams(targetParams.sampleRate, targetParams.bitDepth)
        .then((result) => {
          // Once per real format change — enough to see what the stack actually did.
          console.debug(
            `[BT/Codec] ${applyKey} applied=${result.applied} verified=${result.verified} ` +
              `strategy=${result.strategy}${result.skipped ? ` skipped=${result.skipped}` : ''}`,
          );
        })
        .catch((error: unknown) => {
          console.debug(
            `[BT/Codec] ${applyKey} failed:`,
            error instanceof Error ? error.message : String(error),
          );
        });
      // USB bit-perfect: if exclusive+bitPerfect enabled, push params to USB DAC (best-effort bypass EQ via DIRECT)
      try {
        const usbParams = getSongUsbParams({ samplingRate: targetParams.sampleRate, bitDepth: targetParams.bitDepth });
        if (usbParams) UsbAudio.applyBitPerfectParams(usbParams.sampleRate, usbParams.bitDepth).catch(()=>undefined);
      } catch {}
    },
    [],
  );

  // ── State sync from player → React ────────────────────────────────────────
  //
  // We keep this in a ref so that the player's `stateChange` listener closure
  // always calls the *latest* version without needing to re-subscribe every
  // time a dependency changes.

  const shuffleRef = useRef(shuffle);
  useEffect(() => {
    shuffleRef.current = shuffle;
  }, [shuffle]);

  const syncFromPlayer = useCallback((state: AudioPlayer['state']) => {
    setIsPlaying(state.playbackState === 'playing');
    const syncedTrackId = state.currentTrack?.id ?? null;
    if (
      transcodingErrorTrackIdRef.current &&
      transcodingErrorTrackIdRef.current !== syncedTrackId
    ) {
      transcodingErrorTrackIdRef.current = null;
      setTranscodingError(null);
      setTranscodingRetryAvailable(false);
    }
    setCurrentSongId(syncedTrackId);
    setCurrentSong(
      state.currentTrack
        ? songMapRef.current.get(state.currentTrack.id) ?? null
        : null,
    );
    setDuration(Number.isFinite(state.duration) ? state.duration : 0);
    setCurrentTime(state.position);
    setIsSeekable(!state.currentTrack?.isLive);
    setRepeatState(state.repeatMode);
    setError(state.error?.message ?? null);
    if (state.error && state.currentTrack && isTranscodedStreamUrl(state.currentTrack.url)) {
      transcodingErrorTrackIdRef.current = state.currentTrack.id;
      setTranscodingRetryAvailable(true);
      setTranscodingError(
        `Playback at the selected quality failed. Retry this track as Original. ${state.error.message}`,
      );
    }

    if (state.queue.length > 0) {
      const queueSongs = state.queue
        .map(t => songMapRef.current.get(t.id))
        .filter((s): s is SubsonicSong => Boolean(s));

      if (shuffleRef.current) {
        setShuffledQueue(queueSongs);
      } else {
        setOriginalQueue(queueSongs);
      }
    }

    const currentTrackId = state.currentTrack?.id;
    if (!currentTrackId) {
      lastAppliedCodecRef.current = null;
      return;
    }

    const queueIds = state.queue.map(track => track.id);
    const currentIndex = queueIds.findIndex(id => id === currentTrackId);
    if (currentIndex < 0) return;

    const currentSongMeta = songMapRef.current.get(currentTrackId);
    const nextSongMeta =
      currentIndex + 1 < queueIds.length
        ? songMapRef.current.get(queueIds[currentIndex + 1])
        : null;

    applyOutputParamsForSong(currentSongMeta, nextSongMeta);
  }, [applyOutputParamsForSong]); // stable — reads shuffle via ref, not closure

  const syncFromPlayerRef = useRef(syncFromPlayer);
  useEffect(() => {
    syncFromPlayerRef.current = syncFromPlayer;
  }, [syncFromPlayer]);

  // ── Bluetooth codec auto-switch ──────────────────────────────────────────
  //
  // Headsets renegotiate their codec (e.g. settle on LDAC) a moment after the
  // link comes up, and the per-track dedupe in syncFromPlayer would otherwise
  // skip the switch. Re-run the state sync — with the dedupe cleared — when a
  // music connection appears (or permission is granted mid-session), plus a
  // couple of delayed retries while the codec settles. Native applyPreferredParams
  // only pushes a format the *active* codec advertises, so this is safe for
  // every headset.
  const btReapplyTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const reapplyBtCodec = useCallback(() => {
    btReapplyTimersRef.current.forEach(clearTimeout);
    btReapplyTimersRef.current = [];
    const applyNow = () => {
      lastAppliedCodecRef.current = null;
      const player = playerRef.current;
      if (player) syncFromPlayerRef.current(player.state);
    };
    // Rebind the A2DP proxy first — it can be gone if the BT stack restarted
    // or BLUETOOTH_CONNECT was only just granted. Failures fall through to
    // the retries below.
    BtCodec.connect().catch(() => undefined).then(applyNow, applyNow);
    btReapplyTimersRef.current = [1500, 3500].map(ms => setTimeout(applyNow, ms));
  }, []);

  useEffect(() => {
    let stateSub: { remove(): void } | null = null;
    let permSub: { remove(): void } | null = null;
    try {
      stateSub = SystemUi.onBluetoothState(connected => {
        if (connected) reapplyBtCodec();
      });
    } catch {
      // Native module unavailable (e.g. iOS) — nothing to re-apply.
    }
    try {
      permSub = DeviceEventEmitter.addListener(BLUETOOTH_PERMISSION_GRANTED_EVENT, reapplyBtCodec);
    } catch {
      // Emitter unavailable — permission path simply won't re-trigger.
    }
    return () => {
      stateSub?.remove();
      permSub?.remove();
      btReapplyTimersRef.current.forEach(clearTimeout);
      btReapplyTimersRef.current = [];
    };
  }, [reapplyBtCodec]);

  const tryHydrateAttachedPlayer = useCallback(
    async (
      player: AudioPlayer,
      restoredOriginalQueue: SubsonicSong[],
      restoredShuffledQueue: SubsonicSong[],
      restoredCurrentSongId: string | null,
      restoredWasPlaying: boolean,
    ): Promise<boolean> => {
      try {
        const nativeQueue = await TrackPlayer.getQueue();
        if (!Array.isArray(nativeQueue) || nativeQueue.length === 0) {
          return false;
        }

        const activeIndex = await TrackPlayer.getActiveTrackIndex();
        if (
          activeIndex === undefined ||
          activeIndex === null ||
          activeIndex < 0
        ) {
          return false;
        }

        const knownSongs = [...restoredOriginalQueue, ...restoredShuffledQueue];
        if (knownSongs.length === 0) {
          return false;
        }

        const songById = new Map<string, SubsonicSong>();
        knownSongs.forEach(song => {
          songById.set(song.id, song);
        });

        const nativeIds = nativeQueue.map(track => String(track.id));
        const recoveredSongs = nativeIds
          .map(id => songById.get(id))
          .filter((song): song is SubsonicSong => Boolean(song));

        if (recoveredSongs.length === 0) {
          return false;
        }

        const playable = await buildPlayableQueue(recoveredSongs);
        if (playable.length === 0) {
          return false;
        }

        const activeNativeId = nativeIds[activeIndex];
        const targetSongId = restoredCurrentSongId ?? activeNativeId;
        const startIndex = resolveQueueIndex(playable, targetSongId);
        const progress = await TrackPlayer.getProgress();
        const shouldPlay = restoredWasPlaying;

        await player.setQueue(
          playable.map(item => item.track),
          startIndex,
          false,
        );
        if (Number.isFinite(progress.position) && progress.position > 0) {
          await player.seek(progress.position);
        }
        if (shouldPlay) {
          await player.play();
        }

        if (shuffleRef.current) {
          setShuffledQueue(playable.map(item => item.song));
        } else {
          setOriginalQueue(playable.map(item => item.song));
        }

        return true;
      } catch {
        return false;
      }
    },
    [buildPlayableQueue, resolveQueueIndex],
  );

  // ── Player init & listener wiring ──────────────────────────────────────────
  //
  // This effect runs once per provider *mount*. On every mount — including
  // crash-triggered remounts — it:
  //   1. Gets (or creates) the shared player.
  //   2. Attaches fresh listeners that close over this component instance's
  //      setState functions.
  //   3. Immediately syncs state from the player (catches any changes that
  //      happened while the provider was unmounted/crashed).
  //   4. On unmount: removes *only the listeners*, leaving the player running.

  useEffect(() => {
    let mounted = true;

    // Restore persisted queue state immediately so the UI isn't blank.
    const savedQueue = getItem<SubsonicSong[]>(
      STORES.SETTINGS,
      QUEUE_STORAGE_KEY,
    );
    const savedShuffledQueue = getItem<SubsonicSong[]>(
      STORES.SETTINGS,
      SHUFFLED_QUEUE_STORAGE_KEY,
    );
    const savedShuffle = getItem<boolean>(STORES.SETTINGS, SHUFFLE_STORAGE_KEY);
    const savedCurrentSongId = getItem<string>(
      STORES.SETTINGS,
      CURRENT_SONG_ID_STORAGE_KEY,
    );
    const savedWasPlaying = getItem<boolean>(
      STORES.SETTINGS,
      IS_PLAYING_STORAGE_KEY,
    );

    const savedGapless = getItem<boolean>(STORES.SETTINGS, GAPLESS_STORAGE_KEY);
    if (savedGapless !== null) setGaplessEnabled(savedGapless);
    const savedExclusive = getItem<boolean>(
      STORES.SETTINGS,
      EXCLUSIVE_STORAGE_KEY,
    );
    if (savedExclusive !== null) setExclusiveEnabled(savedExclusive);
    const savedAudioDevice = getItem<string>(
      STORES.SETTINGS,
      AUDIO_DEVICE_STORAGE_KEY,
    );
    if (savedAudioDevice) setAudioDevice(savedAudioDevice);
    const savedAutoplay = getItem<boolean>(
      STORES.SETTINGS,
      AUTOPLAY_STORAGE_KEY,
    );
    if (savedAutoplay !== null) setAutoplayEnabled(savedAutoplay);
    const savedDataSaver = getItem<boolean>(
      STORES.SETTINGS,
      DATA_SAVER_STORAGE_KEY,
    );
    if (savedDataSaver !== null) setDataSaverEnabled(savedDataSaver);

    const restoredOriginalQueue = savedQueue ?? [];
    const restoredShuffledQueue = savedShuffledQueue ?? [];

    // Preload song map so a reattached player can resolve currentTrack -> SubsonicSong.
    [...restoredOriginalQueue, ...restoredShuffledQueue].forEach(song => {
      songMapRef.current.set(song.id, song);
    });

    if (savedQueue) setOriginalQueue(savedQueue);
    if (savedShuffledQueue) setShuffledQueue(savedShuffledQueue);
    if (savedShuffle !== null) setShuffle(savedShuffle);

    setIsLoading(true);

    getOrCreatePlayer()
      .then(async player => {
        if (!mounted) return;

        playerRef.current = player;

        // Cast callbacks are wired via createAudioPlayer in audio-player-bootstrap.
        // Subscribe here so React state stays in sync without calling enableCast.
        const unsubCastState = subscribeCastState((s, d) => {
          setCastState(s);
          setConnectedCastDevice(d);
          setIsCasting(s === 'connected');
        });
        const unsubCastDevices = subscribeCastDevices(d => {
          console.log(d);
          setCastDevices(d);
        });
        const unsubCastSessionStart = subscribeCastSessionStart(d => {
          setConnectedCastDevice(d);
          setCastState('connected');
          setIsCasting(true);
        });
        const unsubCastSessionEnd = subscribeCastSessionEnd(() => {
          setConnectedCastDevice(null);
          setCastState('not_connected');
          setIsCasting(false);
        });
        // Seed initial cast state from player if available
        try {
          setCastState(player.castState ?? null);
          setIsCasting(!!player.castEngine?.isCasting);
          player.castGetDevices?.().then(setCastDevices).catch(() => undefined);
          setConnectedCastDevice(player.castEngine?.connectedDevice ?? null);
        } catch {}

        // Always attach fresh listeners — never guard with an early return.
        // The old listener refs (from a previous mount) were cleaned up in the
        // effect cleanup below, so this is always a new subscription.
        const offStateChange = player.on('stateChange', state => {
          syncFromPlayerRef.current(state);
        });

        const offQueueEnd = player.on('queueEnd', () => {
          onSongEndedCallbacks.current.forEach(cb => cb());
        });

        // Keep the queue stocked ahead of time so background playback never
        // runs dry waiting for a queue-end event to trigger a refill.
        const offTrackChange = player.on('trackChange', () => {
          maybeTopUpAutoplayRef.current?.(false).catch(err =>
            console.warn('[AudioPlayer] Autoplay top-up failed:', err),
          );
        });

        // If this JS instance was recreated while native playback survives,
        // rebuild the wrapper state from native queue/progress + persisted songs.
        const didHydrate = await tryHydrateAttachedPlayer(
          player,
          restoredOriginalQueue,
          restoredShuffledQueue,
          savedCurrentSongId ?? null,
          savedWasPlaying ?? false,
        );

        // Sync whatever state the player is already in (e.g. still playing
        // after a crash-triggered remount).
        if (!didHydrate) {
          syncFromPlayerRef.current(player.state);
        }

        setIsInitialized(true);
        setIsLoading(false);

        // Store unsubscribe fns so the cleanup below can remove them.
        return () => {
          offStateChange();
          offQueueEnd();
          offTrackChange();
          unsubCastState();
          unsubCastDevices();
          unsubCastSessionStart();
          unsubCastSessionEnd();
        };
      })
      .then(cleanup => {
        // If we got a cleanup fn back, wire it into the effect cleanup.
        // We do this in a second `.then` so `mounted` is already set to false
        // by the time the outer cleanup runs.
        if (!mounted && cleanup) cleanup();
        if (mounted) {
          // Store for cleanup below — we can't return from an async effect
          // directly, so we keep it in a ref.
          cleanupRef.current = cleanup ?? null;
        }
      })
      .catch(err => {
        if (!mounted) return;
        setIsInitialized(false);
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to initialize audio player',
        );
        setIsLoading(false);
      });

    return () => {
      mounted = false;
      // Remove this mount's listeners but do NOT destroy/stop the player.
      // The audio will continue; the next mount will re-attach listeners and
      // sync state from whatever the player is currently doing.
      cleanupRef.current?.();
      cleanupRef.current = null;
      playerRef.current = null;
    };
  }, [tryHydrateAttachedPlayer]); // intentionally once per mount; callback is stable

  // ── Persist queue ──────────────────────────────────────────────────────────

  useEffect(() => {
    if (!isInitialized) return;
    setItem(STORES.SETTINGS, QUEUE_STORAGE_KEY, originalQueue);
    setItem(STORES.SETTINGS, SHUFFLED_QUEUE_STORAGE_KEY, shuffledQueue);
    setItem(STORES.SETTINGS, SHUFFLE_STORAGE_KEY, shuffle);
  }, [originalQueue, shuffledQueue, shuffle, isInitialized]);

  useEffect(() => {
    if (!isInitialized) return;
    setItem(STORES.SETTINGS, CURRENT_SONG_ID_STORAGE_KEY, currentSongId);
    setItem(STORES.SETTINGS, IS_PLAYING_STORAGE_KEY, isPlaying);
  }, [currentSongId, isPlaying, isInitialized]);

  useEffect(() => {
    if (!isInitialized) return;
    setItem(STORES.SETTINGS, GAPLESS_STORAGE_KEY, gaplessEnabled);
    setItem(STORES.SETTINGS, EXCLUSIVE_STORAGE_KEY, exclusiveEnabled);
    setItem(STORES.SETTINGS, AUDIO_DEVICE_STORAGE_KEY, audioDevice);
    setItem(STORES.SETTINGS, AUTOPLAY_STORAGE_KEY, autoplayEnabled);
    setItem(STORES.SETTINGS, DATA_SAVER_STORAGE_KEY, dataSaverEnabled);
  }, [
    audioDevice,
    autoplayEnabled,
    dataSaverEnabled,
    exclusiveEnabled,
    gaplessEnabled,
    isInitialized,
  ]);

  // ── Active queue ───────────────────────────────────────────────────────────

  const queue = useMemo(
    () => (shuffle ? shuffledQueue : originalQueue),
    [shuffle, shuffledQueue, originalQueue],
  );

  // ── ensurePlayer ──────────────────────────────────────────────────────────
  //
  // Used by all imperative controls. Returns the player if available; if it's
  // still initialising (shouldn't happen in practice after the effect above)
  // it awaits the shared promise.

  const ensurePlayer = useCallback(async (): Promise<AudioPlayer | null> => {
    if (playerRef.current) return playerRef.current;
    try {
      const player = await getOrCreatePlayer();
      playerRef.current = player;
      return player;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Audio player unavailable');
      return null;
    }
  }, []);

  // ── Controls ───────────────────────────────────────────────────────────────

  const onSongEnded = useCallback((callback: () => void) => {
    onSongEndedCallbacks.current.add(callback);
    return () => {
      onSongEndedCallbacks.current.delete(callback);
    };
  }, []);

  // ── Autoplay ───────────────────────────────────────────────────────────────
  //
  // Autoplay keeps the queue stocked with recommended tracks two ways:
  //
  //   1. Proactive top-up — when upcoming tracks drop to
  //      AUTOPLAY_TOP_UP_THRESHOLD or fewer, fetch the next batch and append
  //      it. This runs on track changes and on app foreground/background
  //      transitions so the native queue is stocked *ahead* of time.
  //   2. Queue-end fallback — if playback still reaches its natural end
  //      (repeat "off"), seed similarity lookups from the ENTIRE current
  //      queue, append the recommended tracks, and keep playing.
  //
  // Without (1), the queue only refilled via a JS `queueEnd` event at the
  // exact moment of exhaustion — which is unreliable while the app is
  // backgrounded, since JS timers are frozen (Android) or JS is suspended
  // (iOS without background audio mode).

  const autoplayEnabledRef = useRef(autoplayEnabled);
  useEffect(() => {
    autoplayEnabledRef.current = autoplayEnabled;
  }, [autoplayEnabled]);

  const repeatRef = useRef(repeat);
  useEffect(() => {
    repeatRef.current = repeat;
  }, [repeat]);

  const currentStationRef = useRef(currentStation);
  useEffect(() => {
    currentStationRef.current = currentStation;
  }, [currentStation]);

  // Shared by both paths: fetch recommendations seeded from the whole queue
  // and append the playable ones. When `advanceToNext` is true (queue-end
  // path), nudge the player onto the freshly appended first track.
  const appendAutoplayRecommendations = useCallback(
    async (advanceToNext: boolean) => {
      if (autoplayInFlightRef.current) {
        // A fetch is already running; if playback ran dry waiting for it,
        // advance as soon as the append finishes.
        if (advanceToNext) pendingQueueAdvanceRef.current = true;
        return;
      }
      if (!autoplayEnabledRef.current) return;
      if (repeatRef.current !== 'off') return;
      if (currentStationRef.current) return; // never autoplay radio streams
      if (isLocalSong(currentSong)) return; // local files never pull server recommendations

      const player = playerRef.current;
      if (!player) return;

      const activeQueue = shuffle ? shuffledQueue : originalQueue;
      const current = currentSong ? [currentSong] : [];
      const seedSongs = current
        .concat(activeQueue.filter(s => s.id !== currentSong?.id));
      if (seedSongs.length === 0) return;

      const queueItems = seedSongs.map(song => ({ song, played: true }));

      autoplayInFlightRef.current = true;
      let appended = false;
      try {
        const recommended = await generateAutoplayQueue(queueItems, {
          count: 10,
        });
        if (recommended.length === 0) return;

        await runQueueMutation(async () => {
          const playable = await buildPlayableQueue(recommended);
          if (playable.length === 0) return;

          // Only append those that are actually playable offline
          const playableIds = new Set(playable.map(p => p.song.id));
          const filteredRecommended = recommended.filter(r => playableIds.has(r.id));
          if (filteredRecommended.length === 0) return;
          setOriginalQueue(prev => [...prev, ...filteredRecommended]);
          setShuffledQueue(prev => [...prev, ...filteredRecommended]);

          await player.addToQueue(playable.map(item => item.track));
          appended = true;
          if (advanceToNext) {
            await player.next();
          }
        });
      } catch (err) {
        console.warn('[AudioPlayer] Autoplay failed:', err);
      } finally {
        autoplayInFlightRef.current = false;
        // A queue-end arrived while this fetch was in flight — resume now
        // that the tracks are appended (only if playback is still ended).
        if (appended && pendingQueueAdvanceRef.current) {
          pendingQueueAdvanceRef.current = false;
          if (player.state.playbackState === 'ended') {
            player.next().catch(() => undefined);
          }
        } else {
          pendingQueueAdvanceRef.current = false;
        }
      }
    },
    [
      buildPlayableQueue,
      currentSong,
      originalQueue,
      runQueueMutation,
      shuffle,
      shuffledQueue,
    ],
  );

  // Queue-end fallback: playback stopped with nothing next — fill and resume.
  useEffect(() => {
    if (!autoplayEnabled) return;
    return onSongEnded(() => {
      appendAutoplayRecommendations(true).catch(() => undefined);
    });
  }, [autoplayEnabled, onSongEnded, appendAutoplayRecommendations]);

  // Proactive top-up: if few tracks remain ahead of the current one, fetch
  // the next batch before the queue runs dry. With `resumeAfterSuspend`, used
  // when returning to the foreground: if playback ran dry while the app was
  // suspended (the queue-end event may have been dropped), fill and resume.
  const maybeTopUpAutoplayQueue = useCallback(
    async (resumeAfterSuspend = false) => {
      if (!autoplayEnabledRef.current) return;
      if (repeatRef.current !== 'off') return;
      if (currentStationRef.current) return;

      const player = playerRef.current;
      if (!player) return;

      const { queue: nativeQueue, currentIndex, playbackState } = player.state;

      if (resumeAfterSuspend) {
        if (playbackState !== 'ended' || nativeQueue.length === 0) return;
        await appendAutoplayRecommendations(true);
        return;
      }

      if (playbackState === 'ended' || playbackState === 'idle') return;
      const remaining = nativeQueue.length - currentIndex - 1;
      if (remaining > AUTOPLAY_TOP_UP_THRESHOLD) return;

      await appendAutoplayRecommendations(false);
    },
    [appendAutoplayRecommendations],
  );

  useEffect(() => {
    maybeTopUpAutoplayRef.current = maybeTopUpAutoplayQueue;
  }, [maybeTopUpAutoplayQueue]);

  // App lifecycle: top up right as the app is backgrounded (so the native
  // queue is stocked for background playback) and again when it returns to
  // the foreground (in case the queue ended while we were suspended).
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') {
        maybeTopUpAutoplayRef.current?.(false).catch(() => undefined);
      } else if (state === 'active') {
        maybeTopUpAutoplayRef.current?.(false).catch(() => undefined);
        maybeTopUpAutoplayRef.current?.(true).catch(() => undefined);
      }
    });
    return () => subscription.remove();
  }, []);

  const seek = useCallback(
    (time: number) => {
      runQueueMutationSync(() => {
        playerRef.current?.seek(time).catch(() => undefined);
      });
    },
    [runQueueMutationSync],
  );

  const clearStationSongPollingTimer = useCallback(() => {
    if (stationSongPollingIntervalRef.current) {
      clearInterval(stationSongPollingIntervalRef.current);
      stationSongPollingIntervalRef.current = null;
    }
  }, []);

  const clearStationPlayHistory = useCallback(() => {
    stationPlayHistoryLastEntryRef.current = null;
    setStationPlayHistory([]);
  }, []);

  const addSongToStationPlayHistory = useCallback(
    (entry: { track: TrackInfo; albumArt: AlbumArtResult }) => {
      const songKey = `song:${entry.track.title.trim()}::${entry.track.artist.trim()}`;
      if (stationPlayHistoryLastEntryRef.current === songKey) return;
      stationPlayHistoryLastEntryRef.current = songKey as `song:${string}`;
      setStationPlayHistory(prev => [...prev, { type: 'song', ...entry }]);
    },
    [],
  );

  const addIntermissionToStationPlayHistory = useCallback(() => {
    if (!stationPlayHistoryLastEntryRef.current) return;
    if (stationPlayHistoryLastEntryRef.current === 'intermission') return;
    stationPlayHistoryLastEntryRef.current = 'intermission';
    setStationPlayHistory(prev => [...prev, { type: 'intermission' }]);
  }, []);

  const updateStationNotificationMetadata = useCallback(
    async (
      station: Station,
      stationSongEntry?: { track: TrackInfo; albumArt: AlbumArtResult } | null,
    ) => {
      const stationUrl = station.urlResolved || station.url;
      if (!stationUrl) return;

      const songTitle = stationSongEntry?.track.title.trim();
      const songArtist = stationSongEntry?.track.artist.trim();

      try {
        await TrackPlayer.updateMetadataForTrack(0, {
          title: songTitle || station.name,
          artist: songArtist || station.country,
          artwork: stationSongEntry?.albumArt.imageUrl || undefined,
        });
      } catch (err) {
        console.error('Failed to update station notification metadata:', err);
      }
    },
    [],
  );

  const play = useCallback(
    async (station: Station) => {
      await runQueueMutation(async () => {
        const player = await ensurePlayer();
        if (!player) return;

        const stationUrl = station.urlResolved || station.url;
        if (!stationUrl) return;

        clearStationSongPollingTimer();
        setCurrentStation(station);
        setCurrentStationSong(null);
        clearStationPlayHistory();
        setCurrentSong(null);
        songMapRef.current.clear();

        await player.setQueue(
          [
            {
              id: `station:${stationUrl}`,
              url: stationUrl,
              title: station.name,
              artist: station.country,
              isLive: true,
            },
          ],
          0,
          true,
        );
      });
    },
    [
      clearStationPlayHistory,
      clearStationSongPollingTimer,
      ensurePlayer,
      runQueueMutation,
    ],
  );

  const playSong = useCallback(
    async (songs: SubsonicSong[], index: number) => {
      await runQueueMutation(async () => {
        const player = await ensurePlayer();
        if (!player) return;

        if (index < 0 || index >= songs.length) return;

        clearStationSongPollingTimer();
        setCurrentStation(null);
        setCurrentStationSong(null);
        clearStationPlayHistory();
        const nextOriginalQueue = songs;
        const nextShuffledQueue = buildPlayQueue(songs, index, true);

        setOriginalQueue(nextOriginalQueue);
        setShuffledQueue(nextShuffledQueue);
        setShuffle(shuffle);

        const activeSongs = shuffle ? nextShuffledQueue : nextOriginalQueue;
        const playable = await buildPlayableQueue(activeSongs);
        if (playable.length === 0) {
          setError('No playable tracks available offline');
          return;
        }
        const startIndex = resolveQueueIndex(playable, activeSongs[index]?.id ?? null);
        setTranscodingError(null);
        setTranscodingRetryAvailable(false);
        transcodingErrorTrackIdRef.current = null;
        await validateSelectedTranscode(playable, startIndex);
        await player.setQueue(playable.map(item => item.track), startIndex, true);
        // Switch the output format (Bluetooth codec / USB bit-perfect) to the
        // tapped song right here: the stateChange path only notices the change
        // whenever a later event happens to carry the new track, so a format
        // change (e.g. hi-res after a CD-quality song) could be missed or land
        // mid-playback.
        applyOutputParamsForSong(
          playable[startIndex]?.song ?? activeSongs[index] ?? null,
          playable[startIndex + 1]?.song ?? null,
        );
        // Warm cache for offline: current track in background (RNFS, not fetch streaming)
        warmCache(activeSongs[index]?.id ?? playable[0]?.song.id ?? '');
      });
    },
    [
      applyOutputParamsForSong,
      buildPlayQueue,
      buildPlayableQueue,
      validateSelectedTranscode,
      clearStationPlayHistory,
      clearStationSongPollingTimer,
      ensurePlayer,
      resolveQueueIndex,
      runQueueMutation,
      shuffle,
      warmCache,
    ],
  );

  const shufflePlay = useCallback(
    async (songs: SubsonicSong[]) => {
      await runQueueMutation(async () => {
        const player = await ensurePlayer();
        if (!player) return;

        clearStationSongPollingTimer();
        setShuffle(true);
        const shuffled = buildPlayQueue(songs, 0, true);
        setOriginalQueue(songs);
        setShuffledQueue(shuffled);
        setCurrentStation(null);
        setCurrentStationSong(null);
        clearStationPlayHistory();

        const playable = await buildPlayableQueue(shuffled);
        if (playable.length === 0) {
          setError('No playable tracks available');
          return;
        }

        setTranscodingError(null);
        setTranscodingRetryAvailable(false);
        transcodingErrorTrackIdRef.current = null;
        await validateSelectedTranscode(playable, 0);
        await player.setQueue(
          playable.map(item => item.track),
          0,
          true,
        );
        warmCache(playable[0]?.song.id ?? shuffled[0]?.id ?? '');
      });
    },
    [
      buildPlayQueue,
      buildPlayableQueue,
      validateSelectedTranscode,
      clearStationPlayHistory,
      clearStationSongPollingTimer,
      ensurePlayer,
      runQueueMutation,
      warmCache,
    ],
  );

  const playFromQueue = useCallback(
    async (songId: string) => {
      await runQueueMutation(async () => {
        const player = await ensurePlayer();
        if (!player) return;

        const activeQueue = shuffle ? shuffledQueue : originalQueue;
        const playable = await buildPlayableQueue(activeQueue);
        if (playable.length === 0) return;

        const index = resolveQueueIndex(playable, songId);
        setTranscodingError(null);
        setTranscodingRetryAvailable(false);
        transcodingErrorTrackIdRef.current = null;
        await validateSelectedTranscode(playable, index);
        await player.setQueue(
          playable.map(item => item.track),
          index,
          true,
        );
      });
    },
    [
      buildPlayableQueue,
      validateSelectedTranscode,
      ensurePlayer,
      originalQueue,
      resolveQueueIndex,
      runQueueMutation,
      shuffledQueue,
      shuffle,
    ],
  );

  const playNext = useCallback(async () => {
    await runQueueMutation(async () => {
      const player = await ensurePlayer();
      if (!player) return;
      await player.next();
    });
  }, [ensurePlayer, runQueueMutation]);

  const playPrevious = useCallback(async () => {
    await runQueueMutation(async () => {
      const player = await ensurePlayer();
      if (!player) return;
      await player.previous();
    });
  }, [ensurePlayer, runQueueMutation]);

  const toggleShuffle = useCallback(async () => {
    await runQueueMutation(async () => {
      const player = await ensurePlayer();
      if (!player) return;

      const nextShuffle = !shuffle;
      setShuffle(nextShuffle);
      shuffleRef.current = nextShuffle;

      const nextQueue = nextShuffle
        ? shuffleArray(originalQueue)
        : [...originalQueue];
      if (nextShuffle) setShuffledQueue(nextQueue);

      const playable = await buildPlayableQueue(nextQueue);
      if (playable.length === 0) return;

      const targetId = currentSong?.id ?? nextQueue[0]?.id;
      const index = resolveQueueIndex(playable, targetId);
      setTranscodingError(null);
      setTranscodingRetryAvailable(false);
      transcodingErrorTrackIdRef.current = null;
      await validateSelectedTranscode(playable, index);
      await player.setQueue(
        playable.map(item => item.track),
        index,
        isPlaying,
      );
    });
  }, [
    buildPlayableQueue,
    validateSelectedTranscode,
    currentSong,
    ensurePlayer,
    isPlaying,
    originalQueue,
    resolveQueueIndex,
    runQueueMutation,
    shuffle,
    shuffleArray,
  ]);

  const enqueueSong = useCallback(
    async (song: SubsonicSong, position: 'next' | 'last') => {
      await runQueueMutation(async () => {
        const player = await ensurePlayer();
        if (!player) return;

        const activeQueue = shuffle ? [...shuffledQueue] : [...originalQueue];

        if (activeQueue.length === 0) {
          await playSong([song], 0);
          return;
        }

        const targetSongId = currentSongId ?? activeQueue[0]?.id ?? song.id;
        const baseQueue = activeQueue.filter(
          queuedSong => queuedSong.id !== song.id,
        );
        const currentIndex = baseQueue.findIndex(
          queuedSong => queuedSong.id === targetSongId,
        );
        const insertionIndex =
          position === 'next'
            ? currentIndex >= 0
              ? currentIndex + 1
              : baseQueue.length
            : baseQueue.length;

        const nextQueue = [
          ...baseQueue.slice(0, insertionIndex),
          song,
          ...baseQueue.slice(insertionIndex),
        ];

        if (shuffle) {
          setShuffledQueue(nextQueue);
        } else {
          setOriginalQueue(nextQueue);
        }

        const playable = await buildPlayableQueue(nextQueue);
        if (playable.length === 0) return;

        const playbackIndex = resolveQueueIndex(playable, targetSongId);
        await player.setQueue(
          playable.map(item => item.track),
          playbackIndex,
          isPlaying,
        );
      });
    },
    [
      buildPlayableQueue,
      currentSongId,
      ensurePlayer,
      isPlaying,
      originalQueue,
      playSong,
      resolveQueueIndex,
      runQueueMutation,
      shuffle,
      shuffledQueue,
    ],
  );

  const addToQueue = useCallback(
    (song: SubsonicSong) => {
      enqueueSong(song, 'last').catch(() => undefined);
    },
    [enqueueSong],
  );

  const queueNext = useCallback(
    (song: SubsonicSong) => {
      enqueueSong(song, 'next').catch(() => undefined);
    },
    [enqueueSong],
  );

  const clearQueue = useCallback(() => {
    runQueueMutation(async () => {
      const player = await ensurePlayer();
      try {
        if (player) {
          await player.stop();
          await player.clearQueue();
        }
      } finally {
        clearStationSongPollingTimer();
        clearStationPlayHistory();
        setCurrentStation(null);
        setCurrentStationSong(null);
        setOriginalQueue([]);
        setShuffledQueue([]);
        setCurrentSongId(null);
        setCurrentSong(null);
        setIsPlaying(false);
        setDuration(0);
        setCurrentTime(0);
        setIsSeekable(false);
        songMapRef.current.clear();
        lastAppliedCodecRef.current = null;
      }
    }).catch(err => {
      setError(err instanceof Error ? err.message : 'Failed to clear playback queue');
    });
  }, [
    clearStationPlayHistory,
    clearStationSongPollingTimer,
    ensurePlayer,
    runQueueMutation,
  ]);

  const removeFromQueue = useCallback(
    (songId: string) => {
      setOriginalQueue(prev => prev.filter(s => s.id !== songId));
      setShuffledQueue(prev => prev.filter(s => s.id !== songId));
      songMapRef.current.delete(songId);
      if (currentSongId === songId) playNext();
    },
    [currentSongId, playNext],
  );

  const setRepeat = useCallback(
    async (mode: RepeatMode) => {
      await runQueueMutation(async () => {
        const player = await ensurePlayer();
        if (!player) return;
        setRepeatState(mode);
        await player.setRepeatMode(mode);
      });
    },
    [ensurePlayer, runQueueMutation],
  );

  const resume = useCallback(async () => {
    await runQueueMutation(async () => {
      const player = await ensurePlayer();
      if (!player) return;
      await player.play();
    });
  }, [ensurePlayer, runQueueMutation]);

  const pause = useCallback(async () => {
    await runQueueMutation(async () => {
      const player = await ensurePlayer();
      if (!player) return;
      clearStationSongPollingTimer();
      setCurrentStationSong(null);
      await player.pause();
    });
  }, [clearStationSongPollingTimer, ensurePlayer, runQueueMutation]);

  const stop = useCallback(async () => {
    await runQueueMutation(async () => {
      const player = await ensurePlayer();
      if (!player) return;
      clearStationSongPollingTimer();
      setCurrentStationSong(null);
      clearStationPlayHistory();
      await player.stop();
    });
  }, [
    clearStationPlayHistory,
    clearStationSongPollingTimer,
    ensurePlayer,
    runQueueMutation,
  ]);

  useEffect(() => {
    clearStationSongPollingTimer();

    if (!isPlaying || !currentStation?.url || currentSong) {
      setCurrentStationSong(null);
      return;
    }

    const stationUrl = currentStation.urlResolved || currentStation.url;
    if (!stationUrl) {
      setCurrentStationSong(null);
      return;
    }

    setCurrentStationSong(null);
    updateStationNotificationMetadata(currentStation, null);

    let cancelled = false;

    const fetchSongMetadata = async () => {
      try {
        const response = await fetch(
          `https://sonder.dablulite.dev/api/radio/get-song?url=${encodeURIComponent(
            stationUrl,
          )}`,
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (cancelled) return;

        if (!data.error && data.StreamTitle) {
          const metaRes = await fetchTrackDataCached(
            data.StreamTitle as string,
          );

          if (metaRes.track && metaRes.albumArt) {
            const stationSongEntry = {
              track: metaRes.track,
              albumArt: metaRes.albumArt,
            };
            await updateStationNotificationMetadata(
              currentStation,
              stationSongEntry,
            );
            setCurrentStationSong(stationSongEntry);
            addSongToStationPlayHistory(stationSongEntry);
          }
        } else {
          await updateStationNotificationMetadata(currentStation, null);
          setCurrentStationSong(null);
          addIntermissionToStationPlayHistory();
          if (data.error === 'No metadata available') {
            console.log(
              `Station ${currentStation.name} does not support song metadata`,
            );
          }
        }
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to fetch song metadata:', err);
        await updateStationNotificationMetadata(currentStation, null);
        setCurrentStationSong(null);
      }
    };

    fetchSongMetadata();
    stationSongPollingIntervalRef.current = setInterval(
      fetchSongMetadata,
      10000,
    );

    return () => {
      cancelled = true;
      clearStationSongPollingTimer();
    };
  }, [
    clearStationSongPollingTimer,
    currentSong,
    currentStation,
    currentStation?.name,
    currentStation?.url,
    currentStation?.urlResolved,
    isPlaying,
    addIntermissionToStationPlayHistory,
    addSongToStationPlayHistory,
    updateStationNotificationMetadata,
  ]);

  const updateSettings = useCallback(
    async (settings: Partial<AudioPlayerState>) => {
      await runQueueMutation(async () => {
        const player = await ensurePlayer();
        if (!player) return;

        if (settings.repeat !== undefined) {
          setRepeatState(settings.repeat);
          await player.setRepeatMode(settings.repeat);
        }
        if (settings.shuffle !== undefined && settings.shuffle !== shuffle) {
          await toggleShuffle();
        }
        if (settings.gaplessEnabled !== undefined)
          setGaplessEnabled(settings.gaplessEnabled);
        if (settings.exclusiveEnabled !== undefined) {
          setExclusiveEnabled(settings.exclusiveEnabled);
          if (settings.exclusiveEnabled) { UsbAudio.requestExclusive(settings.audioDevice ? Number(settings.audioDevice) : undefined).catch(()=>undefined) }
          else UsbAudio.releaseExclusive().catch(()=>undefined);
        }
        if (
          settings.enhancementEnabled !== undefined ||
          settings.enhancementMode !== undefined ||
          settings.bitPerfectEnabled !== undefined
        ) {
          // Queue mutations can finish before React renders the preceding change.
          const prev = enhancementRef.current;
          const next = {
            enhancementEnabled: settings.enhancementEnabled ?? prev.enhancementEnabled,
            enhancementMode: settings.enhancementMode ?? prev.enhancementMode,
            bitPerfectEnabled: settings.bitPerfectEnabled ?? prev.bitPerfectEnabled,
          };
          try {
            await player.setAudioEnhancement(enhancementOptions(next));
          } catch {
            Alert.alert('Playback', 'Could not change audio processing. Try again.');
            return;
          }
          enhancementRef.current = next;
          setEnhancement(next);
          saveEnhancementSettings(next);
        }
        if (settings.autoplayEnabled !== undefined)
          setAutoplayEnabled(settings.autoplayEnabled);
        if (settings.dataSaverEnabled !== undefined)
          setDataSaverEnabled(settings.dataSaverEnabled);
        if (settings.audioDevice !== undefined)
          setAudioDevice(settings.audioDevice);
      });
    },
    [ensurePlayer, runQueueMutation, shuffle, toggleShuffle],
  );

  const rebuildRemoteQueueForQualityMode = useCallback(async () => {
    await runQueueMutation(async () => {
      const player = await ensurePlayer();
      if (!player || currentStation || isCasting) return;

      const state = player.state;
      const activeTrack = state.currentTrack;
      if (
        !activeTrack ||
        !currentSong ||
        currentSong.localFileUri ||
        !/^https?:\/\//i.test(activeTrack.url) ||
        (state.playbackState !== 'playing' && state.playbackState !== 'paused')
      ) {
        return;
      }

      const songs = state.queue
        .map(track => songMapRef.current.get(track.id))
        .filter((song): song is SubsonicSong => Boolean(song));
      if (
        songs.length !== state.queue.length ||
        !songs.some(song => song.id === activeTrack.id)
      ) {
        return;
      }

      const playable = await buildPlayableQueue(songs);
      if (playable.length === 0) return;
      const activeIndex = resolveQueueIndex(playable, activeTrack.id);
      await validateSelectedTranscode(playable, activeIndex);
      const position = state.position;
      const wasPlaying = state.playbackState === 'playing';

      await player.setQueue(
        playable.map(item => item.track),
        activeIndex,
        false,
      );
      if (Number.isFinite(position) && position > 0) {
        await player.seek(position);
      }
      if (wasPlaying) await player.play();
      else await player.pause();
    });
  }, [
    buildPlayableQueue,
    currentSong,
    currentStation,
    ensurePlayer,
    isCasting,
    resolveQueueIndex,
    runQueueMutation,
    validateSelectedTranscode,
  ]);

  const previousDataSaverModeRef = useRef(false);
  useEffect(() => {
    if (!isInitialized) return;
    const active = dataSaverEnabled && isMeteredConnection;
    const previous = previousDataSaverModeRef.current;
    previousDataSaverModeRef.current = active;
    if (previous === active) return;
    rebuildRemoteQueueForQualityMode().catch(error => {
      console.warn('[AudioPlayer] Failed to refresh quality for network mode:', error);
    });
  }, [dataSaverEnabled, isInitialized, isMeteredConnection, rebuildRemoteQueueForQualityMode]);

  const getAudioDevices = useCallback(async (): Promise<AudioDevice[]> => {
    try { const devs = await UsbAudio.getUsbDevices(); return devs.map(d=>({id:String(d.id),name:d.name})) } catch { return [] }
  }, []);
  const refreshDevices = useCallback(async () => {
    const player = playerRef.current;
    if (!player) return; // discovery starts automatically when the player is created
    try {
      // Bounce discovery so stale entries clear and new devices appear, then
      // push the current list straight into React state so the UI updates
      // immediately instead of waiting for the next devices event.
      await player.castStopDiscovery().catch(() => undefined);
      await player.castStartDiscovery().catch(() => undefined);
      const devices = await player.castGetDevices().catch(() => null);
      if (devices) setCastDevices(devices);
    } catch {
      // Cast engine unavailable — the devices event listener still updates us.
    }
  }, []);
  const onDevicesChanged = useCallback(
    (cb: (devices: AudioDevice[]) => void) => {
      const sub = UsbAudio.addListener('UsbAudioExclusiveGranted', async () => {
        try { const devs = await UsbAudio.getUsbDevices(); cb(devs.map(d=>({id:String(d.id),name:d.name}))) } catch {}
      });
      return () => sub.remove();
    },
    [],
  );

  const castStartSession = useCallback(async (deviceId: string) => {
    const p = playerRef.current ?? (await ensurePlayer());
    if (!p) return false;
    const track = p.state.currentTrack;
    if (track && !/^https?:\/\//i.test(track.url) && !track.metadata?.castUrl) {
      throw new Error('This file is only available on your phone. Cast needs a stream the receiver can reach.');
    }
    if (p.castEngine?.connectedDevice?.id === deviceId) return true;
    if (p.isCasting) await p.castEndSession(true);
    return p.castStartSession(deviceId);
  }, [ensurePlayer]);
  const castEndSession = useCallback(async (stopCasting = false) => {
    const player = playerRef.current;
    if (!player) return;
    const resumeLocal = stopCasting && player.isCasting && player.state.playbackState === 'playing';
    await player.castEndSession(stopCasting);
    if (resumeLocal && !player.isCasting) await player.play();
  }, []);

  // ── Context value ──────────────────────────────────────────────────────────

  const contextValue = useMemo(
    () => ({
        isPlaying,
        currentStation,
        currentStationSong,
        stationPlayHistory,
        currentSong,
        currentSongId,
        queue,
        shuffle,
        repeat,
        duration,
        currentTime,
        isSeekable,
        isLoading,
        error,
        transcodingError,
        transcodingRetryAvailable,
        retryCurrentTrackOriginal,
        gaplessEnabled,
        exclusiveEnabled,
        ...enhancement,
        autoplayEnabled,
        dataSaverEnabled,
        audioDevice,
        play,
        playSong,
        shufflePlay,
        playFromQueue,
        resume,
        pause,
        stop,
        seek,
        updateSettings,
        getAudioDevices,
        refreshDevices,
        onSongEnded,
        onDevicesChanged,
        addToQueue,
        queueNext,
        clearQueue,
        removeFromQueue,
        toggleShuffle,
        setRepeat,
        playNext,
        playPrevious,
        castDevices,
        castState,
        connectedCastDevice,
        isCasting,
        castStartSession,
        castEndSession,
    }),
    [
      isPlaying, currentStation, currentStationSong, stationPlayHistory,
      currentSong, currentSongId, queue, shuffle, repeat, duration, currentTime,
      isSeekable, isLoading, error, transcodingError, transcodingRetryAvailable,
      retryCurrentTrackOriginal,
      gaplessEnabled, exclusiveEnabled,
      enhancement, autoplayEnabled, dataSaverEnabled, audioDevice, play, playSong, shufflePlay,
      playFromQueue, resume, pause, stop, seek, updateSettings, getAudioDevices,
      refreshDevices, onSongEnded, onDevicesChanged, addToQueue, queueNext,
      clearQueue, removeFromQueue, toggleShuffle, setRepeat, playNext, playPrevious,
      castDevices, castState, connectedCastDevice, isCasting, castStartSession, castEndSession,
    ],
  );

  return (
    <AudioPlayerContext.Provider value={contextValue}>
      {children}
    </AudioPlayerContext.Provider>
  );
};

export const AudioPlayerProvider = useAudioPlayerProvider;

export const useAudioPlayer = (): AudioPlayerContextType => {
  const context = useContext(AudioPlayerContext);
  if (!context)
    throw new Error('useAudioPlayer must be used within AudioPlayerProvider');
  return context;
};
