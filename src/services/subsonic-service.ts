import { AppState, Platform, type NativeEventSubscription } from 'react-native';
import {
  SubsonicCredentials,
  SubsonicCommandResult,
  SubsonicServerInfo,
  SubsonicConfig,
  DEFAULT_SUBSONIC_CONFIG,
  SubsonicError,
  SubsonicSong,
  ISubsonicService,
  SubsonicSearchCommand,
  SubsonicSearchResult,
} from '../types/subsonic';
import {
  createTranscodingProfileId,
  isLowTranscodingBitrate,
  isTranscodingFormat,
  ORIGINAL_TRANSCODING_PROFILE_ID,
  type TranscodingDiscovery,
  type TranscodingFormat,
  type TranscodingProfile,
} from '../types/transcoding';
import crypto from 'react-native-quick-crypto';
import { deleteItem, getItem, setItem, STORES } from '../utils/storage';
import { getAccountKey } from '../utils/offline-paths';
import { useOfflineDownloadStore } from '../stores/offline-downloads-store';
import { downloadManager } from './download-manager';

async function fetchJsonChecked(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new SubsonicError(`HTTP ${response.status}: ${response.statusText}`, 'API_ERROR');
  }
  return response;
}

/**
 * Generates a random salt string.
 * - Default length: 12
 * - Enforces a minimum length of 6 characters
 * - Uses hex encoding (2 chars per byte)
 */
export function generateSalt(length = 12): string {
  const safeLen = Math.max(6, Math.floor(length));

  // hex encoding produces 2 characters per byte, so we need ceil(len / 2) bytes
  const bytes = Math.ceil(safeLen / 2);

  return crypto.randomBytes(bytes).toString('hex').slice(0, safeLen);
}

/**
 * Returns the MD5 hex digest of the input.
 */
export function md5(input: string): string {
  return crypto.createHash('md5').update(input).digest('hex');
}

const NAVIDROME_REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000;

function getServerInfo(response: Record<string, unknown>): SubsonicServerInfo {
  const type = typeof response.type === 'string' ? response.type.toLowerCase() : '';
  return {
    type: type === 'navidrome' ? 'navidrome' : 'generic',
    serverVersion:
      typeof response.serverVersion === 'string'
        ? response.serverVersion
        : undefined,
  };
}

function parseNavidromeToken(value: string | null): string | null {
  if (!value) return null;
  return value.replace(/^Bearer\s+/i, '').trim() || null;
}

export class SubsonicService implements ISubsonicService {
  private credentialsChangedCallbacks = new Set<
    (status: { configured: boolean; username?: string }) => void
  >();

  private store: {
    get: (key: string) => any;
    set: (key: string, value: any) => void;
    delete: (key: string) => void;
  };
  private credentials: SubsonicCredentials | null = null;
  private config: SubsonicConfig;
  private registeredWindows: Set<number> = new Set();
  private navidromeRefreshTimer: ReturnType<typeof setInterval> | null = null;
  private appStateSubscription: NativeEventSubscription;
  private transcodingDiscoveries = new Map<string, TranscodingDiscovery>();
  private transcodingCallbacks = new Set<(info: TranscodingDiscovery) => void>();
  private transcodingDiscoveryPromises = new Map<string, Promise<TranscodingDiscovery>>();

  constructor() {
    this.config = DEFAULT_SUBSONIC_CONFIG;

    // Initialize electron-store for persistent storage
    this.store = {
      get: (key: string) => {
        return getItem(STORES.SUBSONIC_SERVICE, key);
      },
      set: (key: string, value: any) => {
        setItem(STORES.SUBSONIC_SERVICE, key, value);
      },
      delete: (key: string) => {
        deleteItem(STORES.SUBSONIC_SERVICE, key);
      },
    };

    this.appStateSubscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        this.refreshNavidromeTokenIfNeeded();
      }
    });

    // Load credentials from store
    this.loadCredentials();
  }

  /**
   * Load credentials from persistent storage
   */
  private loadCredentials(): void {
    try {
      const storedData = this.store.get('credentials') as
        | Record<string, unknown>
        | undefined;
      if (storedData && typeof storedData === 'object') {
        const creds = storedData as Record<string, unknown>;
        // Decrypt sensitive fields using safeStorage
        const decryptedPassword = creds.hashedPassword;
        const decryptedSalt = creds.passwordSalt;

        this.credentials = {
          username: creds.username as string,
          serverUrl: creds.serverUrl as string,
          hashedPassword: decryptedPassword as string,
          passwordSalt: decryptedSalt as string,
          serverInfo:
            creds.serverInfo && typeof creds.serverInfo === 'object'
              ? (creds.serverInfo as SubsonicServerInfo)
              : undefined,
          navidromeToken:
            typeof creds.navidromeToken === 'string'
              ? creds.navidromeToken
              : undefined,
          navidromeClientId:
            typeof creds.navidromeClientId === 'string'
              ? creds.navidromeClientId
              : undefined,
          navidromeTokenRefreshedAt:
            typeof creds.navidromeTokenRefreshedAt === 'number'
              ? creds.navidromeTokenRefreshedAt
              : undefined,
        };
      }
    } catch (error) {
      console.error('Failed to load Subsonic credentials:', error);
      this.credentials = null;
    } finally {
      if (this.credentials) {
        const accountKey = getAccountKey(this.credentials.serverUrl, this.credentials.username);
        useOfflineDownloadStore.getState().initializeForAccount(accountKey);
        this.startNavidromeTokenRefresh();
      } else {
        useOfflineDownloadStore.getState().initializeForAccount(null);
      }
      this.emitCredentialsChanged();
      if (this.credentials && !this.credentials.serverInfo) {
        this.ping().catch(() => undefined);
      }
    }
  }

  /**
   * Save credentials to persistent storage with encryption
   */
  private async saveCredentials(): Promise<void> {
    try {
      if (!this.credentials) {
        this.store.delete('credentials');
        useOfflineDownloadStore.getState().initializeForAccount(null);
        return;
      }

      // Encrypt sensitive fields using safeStorage
      const encryptedPassword = this.credentials.hashedPassword;
      const encryptedSalt = this.credentials.passwordSalt;

      this.store.set('credentials', {
        username: this.credentials.username,
        serverUrl: this.credentials.serverUrl,
        hashedPassword: encryptedPassword,
        passwordSalt: encryptedSalt,
        serverInfo: this.credentials.serverInfo,
        navidromeToken: this.credentials.navidromeToken,
        navidromeClientId: this.credentials.navidromeClientId,
        navidromeTokenRefreshedAt: this.credentials.navidromeTokenRefreshedAt,
      });
      const accountKey = getAccountKey(this.credentials.serverUrl, this.credentials.username);
      useOfflineDownloadStore.getState().initializeForAccount(accountKey);
    } catch {
      throw new SubsonicError(
        'Failed to save credentials to storage',
        'STORAGE_ERROR',
      );
    }
  }

  /**
   * Set Subsonic credentials
   */
  async setCredentials(
    username: string,
    password: string,
    serverUrl: string,
  ): Promise<SubsonicCommandResult> {
    // Validate server URL
    if (!this.validateServerUrl(serverUrl)) {
      throw new SubsonicError('Invalid server URL format', 'INVALID_URL');
    }

    // Normalize server URL (remove trailing slash)
    const normalizedUrl = serverUrl.replace(/\/$/, '');

    // Generate a permanent salt for this password
    const salt = generateSalt(12);

    // Hash the password with the salt
    const hashedPassword = md5(password + salt);

    try {
      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: salt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        f: 'json',
      });

      const apiUrl = `${normalizedUrl}/rest/ping?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res?.['subsonic-response'];

      if (subsonicResponse?.status !== 'ok') {
        throw new SubsonicError('Ping failed', 'API_ERROR');
      }

      this.credentials = {
        username,
        serverUrl: normalizedUrl,
        hashedPassword,
        passwordSalt: salt,
        serverInfo: getServerInfo(subsonicResponse),
      };

      await this.saveCredentials();
      this.startNavidromeTokenRefresh();
      if (this.credentials.serverInfo?.type === 'navidrome') {
        await this.loginToNavidrome(password);
      }
      this.emitCredentialsChanged();

      return {
        success: true,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Ping failed';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic ping error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  getAvatar(): string | null {
    if (!this.credentials) {
      return null
    }

    const { serverUrl, username, hashedPassword, passwordSalt } = this.credentials

    const params = new URLSearchParams({
      u: username,
      t: hashedPassword,
      s: passwordSalt,
      c: this.config.clientName,
      v: this.config.apiVersion,
      username
    })

    return `${serverUrl}/rest/getAvatar?${params.toString()}`
  }

  /**
   * Clear stored credentials
   */
  async clearCredentials(): Promise<SubsonicCommandResult> {
    const prevCredentials = this.credentials;
    if (prevCredentials) {
      const accountKey = getAccountKey(prevCredentials.serverUrl, prevCredentials.username);
      downloadManager.clearAccount(accountKey).catch(err => {
        console.warn('Failed to clear offline downloads on logout:', err);
      });
    }

    this.credentials = null;
    this.stopNavidromeTokenRefresh();
    try {
      await this.saveCredentials();
      useOfflineDownloadStore.getState().initializeForAccount(null);
      this.emitCredentialsChanged();
      return { success: true };
    } catch {
      throw new SubsonicError('Failed to clear credentials', 'STORAGE_ERROR');
    }
  }

  /**
   * Get deterministic account key for current credentials
   */
  getAccountKey(): string | null {
    if (!this.credentials) return null;
    return getAccountKey(this.credentials.serverUrl, this.credentials.username);
  }

  /**
   * Check if credentials are configured
   */
  hasCredentials(): boolean {
    return this.credentials !== null;
  }

  /**
   * Get credentials status
   */
  getServerInfo(): SubsonicServerInfo | null {
    return this.credentials?.serverInfo ?? null;
  }

  getNavidromeToken(): string | null {
    return this.credentials?.serverInfo?.type === 'navidrome'
      ? this.credentials.navidromeToken ?? null
      : null;
  }

  async getCredentialsStatus(): Promise<{
    configured: boolean;
    username?: string;
  }> {
    if (!this.credentials) {
      return { configured: false };
    }

    return {
      configured: true,
      username: this.credentials.username,
    };
  }

  async refreshNavidromeToken(): Promise<boolean> {
    const credentials = this.credentials;
    if (
      !credentials ||
      credentials.serverInfo?.type !== 'navidrome' ||
      !credentials.navidromeToken ||
      !credentials.navidromeClientId
    ) {
      return false;
    }

    try {
      const response = await fetch(
        `${credentials.serverUrl}/api/keepalive/keepalive`,
        {
          headers: {
            'x-nd-authorization': `Bearer ${credentials.navidromeToken}`,
            'x-nd-client-unique-id': credentials.navidromeClientId,
          },
        },
      );
      if (!response.ok) return false;

      const rotatedToken = parseNavidromeToken(
        response.headers.get('x-nd-authorization'),
      );
      if (rotatedToken) credentials.navidromeToken = rotatedToken;
      credentials.navidromeTokenRefreshedAt = Date.now();
      await this.saveCredentials();
      return true;
    } catch (error) {
      console.warn('Navidrome token refresh failed:', error);
      return false;
    }
  }

  private async loginToNavidrome(password: string): Promise<void> {
    const credentials = this.credentials;
    if (!credentials || credentials.serverInfo?.type !== 'navidrome') return;

    try {
      const response = await fetch(`${credentials.serverUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: credentials.username, password }),
      });
      if (!response.ok) return;

      const payload = await response.json();
      if (
        typeof payload?.token !== 'string' ||
        typeof payload?.id !== 'string'
      ) {
        return;
      }

      credentials.navidromeToken = payload.token;
      credentials.navidromeClientId = payload.id;
      credentials.navidromeTokenRefreshedAt = Date.now();
      await this.saveCredentials();
    } catch (error) {
      console.warn('Navidrome token login failed:', error);
    }
  }

  private startNavidromeTokenRefresh(): void {
    this.stopNavidromeTokenRefresh();
    if (this.credentials?.serverInfo?.type !== 'navidrome') return;

    this.navidromeRefreshTimer = setInterval(
      () => this.refreshNavidromeTokenIfNeeded(),
      NAVIDROME_REFRESH_INTERVAL_MS,
    );
    this.refreshNavidromeTokenIfNeeded();
  }

  private stopNavidromeTokenRefresh(): void {
    if (this.navidromeRefreshTimer) {
      clearInterval(this.navidromeRefreshTimer);
      this.navidromeRefreshTimer = null;
    }
  }

  private refreshNavidromeTokenIfNeeded(): void {
    if (AppState.currentState !== 'active') return;
    const refreshedAt = this.credentials?.navidromeTokenRefreshedAt ?? 0;
    if (Date.now() - refreshedAt >= NAVIDROME_REFRESH_INTERVAL_MS) {
      this.refreshNavidromeToken().catch(() => undefined);
    }
  }

  getTranscodingInfo(): TranscodingDiscovery {
    const accountKey = this.getAccountKey();
    if (!accountKey) {
      return { status: 'unavailable', profiles: [], reason: 'request-failed' };
    }
    const cached =
      this.transcodingDiscoveries.get(accountKey) ??
      getItem<TranscodingDiscovery>(
        STORES.SUBSONIC_SERVICE,
        `transcoding:${accountKey}`,
      );
    return cached ?? { status: 'checking', profiles: [] };
  }

  getSelectedTranscodingProfile(): TranscodingProfile | null {
    const accountKey = this.getAccountKey();
    if (!accountKey) return null;
    const selectedId = getItem<string>(
      STORES.SUBSONIC_SERVICE,
      `transcoding-selection:${accountKey}`,
    );
    if (!selectedId || selectedId === ORIGINAL_TRANSCODING_PROFILE_ID) return null;
    return this.resolveSelectableTranscodingProfile(
      selectedId,
      this.getTranscodingInfo().profiles,
    );
  }

  private resolveSelectableTranscodingProfile(
    profileId: string,
    discoveredProfiles: TranscodingProfile[],
  ): TranscodingProfile | null {
    const discovered = discoveredProfiles.find(profile => profile.id === profileId);
    if (discovered) return discovered;

    const match = /^(opus|mp3|aac|ogg):(\d+)$/.exec(profileId);
    if (!match) return null;
    const format = match[1] as Exclude<TranscodingFormat, 'flac16'>;
    const rateKbps = Number(match[2]);
    if (
      !isLowTranscodingBitrate(rateKbps) ||
      !discoveredProfiles.some(profile => profile.format === format)
    ) {
      return null;
    }
    return {
      id: profileId,
      format,
      rateKbps,
      serverDefault: false,
    };
  }

  getSelectedTranscodingProfileId(): string {
    return this.getSelectedTranscodingProfile()?.id ?? ORIGINAL_TRANSCODING_PROFILE_ID;
  }

  getTranscodingCacheKey(songId: string): string {
    const accountKey = this.getAccountKey() ?? 'unconfigured';
    return JSON.stringify([
      accountKey,
      songId,
      this.getSelectedTranscodingProfileId(),
    ]);
  }

  setSelectedTranscodingProfile(profileId: string): boolean {
    const accountKey = this.getAccountKey();
    if (!accountKey) return false;
    if (
      profileId !== ORIGINAL_TRANSCODING_PROFILE_ID &&
      !this.resolveSelectableTranscodingProfile(
        profileId,
        this.getTranscodingInfo().profiles,
      )
    ) {
      return false;
    }
    setItem(
      STORES.SUBSONIC_SERVICE,
      `transcoding-selection:${accountKey}`,
      profileId,
    );
    const info = this.getTranscodingInfo();
    this.transcodingCallbacks.forEach(callback => callback(info));
    return true;
  }

  onTranscodingChanged(callback: (info: TranscodingDiscovery) => void): () => void {
    this.transcodingCallbacks.add(callback);
    callback(this.getTranscodingInfo());
    return () => this.transcodingCallbacks.delete(callback);
  }

  async discoverTranscoding(refresh = false): Promise<TranscodingDiscovery> {
    const credentials = this.credentials;
    const accountKey = this.getAccountKey();
    if (!credentials || !accountKey) {
      return { status: 'unavailable', profiles: [], reason: 'request-failed' };
    }

    const pending = this.transcodingDiscoveryPromises.get(accountKey);
    if (pending) return pending;

    const current = this.getTranscodingInfo();
    if (!refresh && (current.status === 'ready' || current.status === 'none')) {
      return current;
    }

    this.publishTranscodingInfo(accountKey, { status: 'checking', profiles: [] });
    const discovery = this.discoverTranscodingForCurrentAccount()
      .catch((): TranscodingDiscovery => ({
        status: 'unavailable',
        profiles: [],
        reason: 'request-failed',
      }))
      .then(info => {
        this.publishTranscodingInfo(accountKey, {
          ...info,
          discoveredAt: Date.now(),
        });
        this.reconcileSelectedTranscodingProfile(accountKey, info.profiles);
        return info;
      })
      .finally(() => this.transcodingDiscoveryPromises.delete(accountKey));
    this.transcodingDiscoveryPromises.set(accountKey, discovery);
    return discovery;
  }

  private publishTranscodingInfo(
    accountKey: string,
    info: TranscodingDiscovery,
  ): void {
    this.transcodingDiscoveries.set(accountKey, info);
    setItem(STORES.SUBSONIC_SERVICE, `transcoding:${accountKey}`, info);
    this.transcodingCallbacks.forEach(callback => callback(info));
  }

  private reconcileSelectedTranscodingProfile(
    accountKey: string,
    profiles: TranscodingProfile[],
  ): void {
    const key = `transcoding-selection:${accountKey}`;
    const selectedId = getItem<string>(STORES.SUBSONIC_SERVICE, key);
    if (
      selectedId &&
      selectedId !== ORIGINAL_TRANSCODING_PROFILE_ID &&
      !this.resolveSelectableTranscodingProfile(selectedId, profiles)
    ) {
      setItem(STORES.SUBSONIC_SERVICE, key, ORIGINAL_TRANSCODING_PROFILE_ID);
    }
  }

  private async discoverTranscodingForCurrentAccount(): Promise<TranscodingDiscovery> {
    if (
      this.credentials?.serverInfo?.type === 'navidrome' &&
      this.credentials.navidromeToken &&
      this.credentials.navidromeClientId
    ) {
      const profiles = await this.discoverNavidromeProfiles();
      return {
        status: profiles.length ? 'ready' : 'none',
        profiles,
        source: 'navidrome',
      };
    }

    return this.discoverOpenSubsonicProfiles();
  }

  private async discoverNavidromeProfiles(): Promise<TranscodingProfile[]> {
    const credentials = this.credentials;
    if (!credentials?.navidromeToken || !credentials.navidromeClientId) return [];

    const response = await fetch(`${credentials.serverUrl}/api/transcoding`, {
      headers: {
        'x-nd-authorization': `Bearer ${credentials.navidromeToken}`,
        'x-nd-client-unique-id': credentials.navidromeClientId,
      },
    });
    if (!response.ok) throw new Error(`Navidrome transcoding HTTP ${response.status}`);

    const rotatedToken = parseNavidromeToken(
      response.headers.get('x-nd-authorization'),
    );
    if (rotatedToken) {
      credentials.navidromeToken = rotatedToken;
      credentials.navidromeTokenRefreshedAt = Date.now();
      await this.saveCredentials();
    }

    const payload = await response.json();
    const rows = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.data)
        ? payload.data
        : null;
    if (!rows) throw new Error('Unexpected Navidrome transcoding response.');
    const profiles = new Map<string, TranscodingProfile>();
    for (const row of rows) {
      if (!row || !isTranscodingFormat(row.targetFormat)) continue;
      const rawRate = Number(row.defaultBitRate);
      const rateKbps = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : undefined;
      const profile: TranscodingProfile = {
        id: createTranscodingProfileId(row.targetFormat, rateKbps),
        format: row.targetFormat,
        rateKbps,
        serverDefault: row.serverDefault === true || row.isDefault === true || row.default === true,
      };
      profiles.set(profile.id, profile);
    }
    return [...profiles.values()];
  }

  private async discoverOpenSubsonicProfiles(): Promise<TranscodingDiscovery> {
    const credentials = this.credentials;
    if (!credentials) {
      return { status: 'unavailable', profiles: [], reason: 'request-failed' };
    }

    const extensionParams = new URLSearchParams({
      u: credentials.username,
      t: credentials.hashedPassword,
      s: credentials.passwordSalt,
      c: this.config.clientName,
      v: this.config.apiVersion,
      f: 'json',
    });
    const extensionResponse = await fetch(
      `${credentials.serverUrl}/rest/getOpenSubsonicExtensions?${extensionParams.toString()}`,
    );
    if (!extensionResponse.ok) {
      return { status: 'unavailable', profiles: [], reason: 'request-failed' };
    }
    const extensionPayload = await extensionResponse.json();
    const root = extensionPayload?.['subsonic-response'];
    if (root?.status !== 'ok') {
      return { status: 'unavailable', profiles: [], reason: 'request-failed' };
    }
    const extensions = Array.isArray(root?.openSubsonicExtensions?.extension)
      ? root.openSubsonicExtensions.extension
      : Array.isArray(root?.extension)
        ? root.extension
        : [];
    if (!extensions.some((extension: any) => extension?.name === 'transcoding')) {
      return {
        status: 'unavailable',
        profiles: [],
        source: 'opensubsonic',
        reason: 'unsupported',
      };
    }

    const sampleSongs = await this.getRandomSongs(1);
    const sample = sampleSongs[0];
    if (!sample?.id) {
      return {
        status: 'unavailable',
        profiles: [],
        source: 'opensubsonic',
        reason: 'no-sample',
      };
    }

    const formats: TranscodingFormat[] = ['opus', 'mp3', 'aac', 'ogg', 'flac16'];
    const profiles: TranscodingProfile[] = [];
    let successfulProbeCount = 0;
    for (const format of formats) {
      let decision: any | null;
      try {
        decision = await this.probeTranscodeDecision(sample.id, [format]);
        successfulProbeCount++;
      } catch {
        continue;
      }
      if (
        decision?.canTranscode !== true ||
        String(decision?.transcodeStream?.container ?? '').toLowerCase() !== format
      ) {
        continue;
      }
      const rawBitrate = Number(decision.transcodeStream?.audioBitrate);
      const rateKbps = Number.isFinite(rawBitrate) && rawBitrate > 0
        ? Math.max(1, Math.round(rawBitrate > 1000 ? rawBitrate / 1000 : rawBitrate))
        : undefined;
      profiles.push({
        id: createTranscodingProfileId(format, rateKbps),
        format,
        rateKbps,
        serverDefault: false,
      });
    }

    let baseline: any | null = null;
    try {
      baseline = await this.probeTranscodeDecision(sample.id, formats);
      successfulProbeCount++;
    } catch {}
    if (!successfulProbeCount) {
      return {
        status: 'unavailable',
        profiles: [],
        source: 'opensubsonic',
        reason: 'request-failed',
      };
    }
    const baselineFormat = String(
      baseline?.transcodeStream?.container ?? '',
    ).toLowerCase();
    const baselineBitrate = Number(baseline?.transcodeStream?.audioBitrate);
    const baselineRateKbps = Number.isFinite(baselineBitrate) && baselineBitrate > 0
      ? Math.max(1, Math.round(baselineBitrate > 1000 ? baselineBitrate / 1000 : baselineBitrate))
      : undefined;
    const defaultProfile = profiles.find(profile =>
      profile.format === baselineFormat &&
      (baselineRateKbps === undefined || profile.rateKbps === baselineRateKbps),
    );
    if (defaultProfile) defaultProfile.serverDefault = true;

    return {
      status: profiles.length ? 'ready' : 'none',
      profiles,
      source: 'opensubsonic',
    };
  }

  private async probeTranscodeDecision(
    songId: string,
    formats: TranscodingFormat[],
  ): Promise<any | null> {
    const credentials = this.credentials;
    if (!credentials) return null;
    const params = new URLSearchParams({
      u: credentials.username,
      t: credentials.hashedPassword,
      s: credentials.passwordSalt,
      c: this.config.clientName,
      v: this.config.apiVersion,
      f: 'json',
      mediaId: songId,
      mediaType: 'song',
    });
    const transcodingProfiles = formats.map(format => ({
      container: format,
      audioCodec: format === 'flac16' ? 'flac' : format,
      protocol: 'http',
      maxAudioChannels: 2,
    }));
    const response = await fetch(
      `${credentials.serverUrl}/rest/getTranscodeDecision?${params.toString()}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: this.config.clientName,
          platform: Platform.OS,
          transcodingProfiles,
        }),
      },
    );
    if (!response.ok) {
      throw new Error(`getTranscodeDecision HTTP ${response.status}`);
    }
    const payload = await response.json();
    const root = payload?.['subsonic-response'];
    const decision = root?.transcodeDecision;
    if (root?.status !== 'ok' || !decision || typeof decision !== 'object') {
      throw new Error('Invalid getTranscodeDecision response.');
    }
    return decision;
  }

  async getNewlyAddedAlbums(
    options: { size: string; offset: string } = { size: '10', offset: '0' },
  ): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        type: 'newest',
        f: 'json',
        ...options,
      });

      const apiUrl = `${serverUrl}/rest/getAlbumList2?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok' || !subsonicResponse.albumList2) {
        throw new SubsonicError(
          'Failed to parse newly added albums',
          'API_ERROR',
        );
      }

      const albumList = subsonicResponse.albumList2.album;

      return {
        success: true,
        data: albumList,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to fetch newly added albums';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic getNewlyAddedAlbums error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  get username() {
    return this.credentials?.username || null;
  }

  async ping(): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        f: 'json',
      });

      const apiUrl = `${serverUrl}/rest/ping?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok') {
        throw new SubsonicError('Ping failed', 'API_ERROR');
      }
      this.credentials.serverInfo = getServerInfo(subsonicResponse);
      await this.saveCredentials();
      this.startNavidromeTokenRefresh();

      return {
        success: true,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Ping failed';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic ping error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  private async fetchSongs(
    endpoint: string,
    params: Record<string, string>,
    extract: (res: Record<string, unknown>) => SubsonicSong[],
  ): Promise<SubsonicSong[]> {
    if (!this.credentials) return [];

    const { serverUrl, username, hashedPassword, passwordSalt } =
      this.credentials;

    const urlParams = new URLSearchParams({
      u: username,
      t: hashedPassword,
      s: passwordSalt,
      c: this.config.clientName,
      v: this.config.apiVersion,
      f: 'json',
      ...params,
    });

    const apiUrl = `${serverUrl}/rest/${endpoint}?${urlParams.toString()}`;
    const response = await fetchJsonChecked(apiUrl);
    const res = await response.json();
    const subsonicResponse = res['subsonic-response'];

    if (subsonicResponse.status !== 'ok') return [];
    return extract(subsonicResponse);
  }

  async getSimilarSongs2(id: string, count = 50): Promise<SubsonicSong[]> {
    try {
      return await this.fetchSongs(
        'getSimilarSongs2',
        { id, count: String(count) },
        res => {
          const similar = (res as { similarSongs2?: { song?: SubsonicSong[] } })
            .similarSongs2;
          return similar?.song ?? [];
        },
      );
    } catch {
      return [];
    }
  }

  async getSongsByGenre(genre: string, count = 50): Promise<SubsonicSong[]> {
    try {
      return await this.fetchSongs(
        'getSongsByGenre',
        { genre, count: String(count) },
        res => {
          const byGenre = (res as { songsByGenre?: { song?: SubsonicSong[] } })
            .songsByGenre;
          return byGenre?.song ?? [];
        },
      );
    } catch {
      return [];
    }
  }

  async getTopSongs(artist: string, count = 50): Promise<SubsonicSong[]> {
    try {
      return await this.fetchSongs(
        'getTopSongs',
        { artist, count: String(count) },
        res => {
          const top = (res as { topSongs?: { song?: SubsonicSong[] } }).topSongs;
          return top?.song ?? [];
        },
      );
    } catch {
      return [];
    }
  }

  async getRandomSongs(count = 50): Promise<SubsonicSong[]> {
    try {
      return await this.fetchSongs(
        'getRandomSongs',
        { count: String(count) },
        res => {
          const random = (res as { randomSongs?: { song?: SubsonicSong[] } })
            .randomSongs;
          return random?.song ?? [];
        },
      );
    } catch {
      return [];
    }
  }

  async getGenres(): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        f: 'json',
      });

      const apiUrl = `${serverUrl}/rest/getGenres?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (
        subsonicResponse.status !== 'ok' ||
        !subsonicResponse.genres ||
        !Array.isArray(subsonicResponse.genres.genre)
      ) {
        throw new SubsonicError('Failed to fetch genres', 'API_ERROR');
      }

      return {
        success: true,
        data: subsonicResponse.genres.genre as string[],
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Failed to fetch genres';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic getGenres error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  /**
   * Validate server URL format
   */
  validateServerUrl(serverUrl: string): boolean {
    try {
      const url = new URL(serverUrl);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }

  /**
   * Generate a stream URL for a song
   */
  generateStreamUrl(songId: string, profile?: TranscodingProfile | null): string | null {
    if (!this.credentials) {
      return null;
    }

    if (!songId || songId.trim() === '') {
      return null;
    }

    const { serverUrl, username, hashedPassword, passwordSalt } =
      this.credentials;

    // Build the stream endpoint URL
    const params = new URLSearchParams({
      u: username,
      t: hashedPassword,
      s: passwordSalt,
      c: this.config.clientName,
      v: this.config.apiVersion,
      id: songId,
      format:
        profile && profile.id !== ORIGINAL_TRANSCODING_PROFILE_ID
          ? profile.format
          : 'raw',
    });
    if (
      profile &&
      profile.id !== ORIGINAL_TRANSCODING_PROFILE_ID &&
      profile.rateKbps &&
      profile.rateKbps > 0
    ) {
      params.set('maxBitRate', String(profile.rateKbps));
    }

    return `${serverUrl}/rest/stream?${params.toString()}`;
  }

  async validateTranscodingStream(
    songId: string,
    profile: TranscodingProfile,
  ): Promise<{ valid: boolean; message?: string }> {
    const streamUrl = this.generateStreamUrl(songId, profile);
    if (!streamUrl) return { valid: false, message: 'No authenticated stream URL.' };

    try {
      const response = await fetch(streamUrl, {
        headers: { Range: 'bytes=0-0' },
      });
      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      const validStatus = response.status === 200 || response.status === 206;
      const expectedTypes: Record<TranscodingFormat, string[]> = {
        opus: ['audio/ogg', 'audio/opus', 'application/ogg'],
        mp3: ['audio/mpeg', 'audio/mp3'],
        aac: ['audio/aac', 'audio/aacp', 'audio/mp4'],
        ogg: ['audio/ogg', 'application/ogg'],
        flac16: ['audio/flac', 'audio/x-flac'],
      };
      const validMime = expectedTypes[profile.format].some(type => contentType.includes(type));
      try {
        const responseBody = (response as Response & {
          body?: { cancel?: () => Promise<void> };
        }).body;
        await responseBody?.cancel?.();
      } catch {}
      if (!validStatus) {
        return { valid: false, message: `Server returned HTTP ${response.status}.` };
      }
      if (!validMime) {
        return {
          valid: false,
          message: contentType
            ? `Server returned ${contentType} instead of ${profile.format} audio.`
            : 'The server did not identify the transcoded audio format.',
        };
      }
      return { valid: true };
    } catch {
      return { valid: false, message: 'Could not validate the transcoded stream.' };
    }
  }

  async scrobble(
    songId: string,
    submission: boolean,
  ): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      if (!songId || songId.trim() === '') {
        throw new SubsonicError('Invalid song ID provided', 'INVALID_SONG_ID');
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        id: songId,
        f: 'json',
        submission: String(submission),
      });

      const apiUrl = `${serverUrl}/rest/scrobble?${params.toString()}`;

      // Fetch song metadata
      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok' || !subsonicResponse.albumList2) {
        throw new SubsonicError('Failed to scrobble song', 'API_ERROR');
      }

      return {
        success: true,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Failed to scrobble song';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic scrobble error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  /**
   * Returns a cover art image URL.
   */
  getCoverArtUrl(id: string, size?: number): string | null {
    if (!this.credentials) {
      return null;
    }

    if (!id || id.trim() === '') {
      return null;
    }

    const { serverUrl, username, hashedPassword, passwordSalt } =
      this.credentials;

    // Build the stream endpoint URL
    const params = new URLSearchParams({
      u: username,
      t: hashedPassword,
      s: passwordSalt,
      c: this.config.clientName,
      v: this.config.apiVersion,
      id,
      size: size ? size.toString() : '',
    });

    return `${serverUrl}/rest/getCoverArt?${params.toString()}`;
  }

  async getMostPlayed(
    options: { offset: string; size: string } = { offset: '0', size: '10' },
  ): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      // Build the getSong endpoint URL
      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        type: 'frequent',
        f: 'json',
        ...options,
      });

      const apiUrl = `${serverUrl}/rest/getAlbumList2?${params.toString()}`;

      // Fetch song metadata
      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok' || !subsonicResponse.albumList2) {
        throw new SubsonicError('Failed to parse song metadata', 'API_ERROR');
      }

      const albumList = subsonicResponse.albumList2;

      if (!albumList) {
        throw new SubsonicError('Failed to parse song metadata', 'API_ERROR');
      }

      return {
        success: true,
        data: albumList,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to fetch song metadata';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic getSong error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async getRandomAlbums(
    options: { size: string } = { size: '10' },
  ): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        type: 'random',
        f: 'json',
        ...options,
      });

      const apiUrl = `${serverUrl}/rest/getAlbumList2?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok' || !subsonicResponse.albumList2) {
        throw new SubsonicError('Failed to parse random albums', 'API_ERROR');
      }

      const albumList = subsonicResponse.albumList2.album;

      return {
        success: true,
        data: albumList,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to fetch random albums';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic getRandomAlbums error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async search(options: SubsonicSearchCommand): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      if (!options.query || options.query.trim() === '') {
        return { success: true, data: { song: [], album: [], artist: [] } };
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        query: options.query,
        songCount: (options.size || 20).toString(),
        albumCount: (options.size || 20).toString(),
        artistCount: (options.size || 20).toString(),
        songOffset: (options.offset || 0).toString(),
        albumOffset: (options.offset || 0).toString(),
        artistOffset: (options.offset || 0).toString(),
        f: 'json',
      });

      const apiUrl = `${serverUrl}/rest/search3?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok' || !subsonicResponse.searchResult3) {
        throw new SubsonicError(
          'Failed to search Subsonic library',
          'API_ERROR',
        );
      }

      return {
        success: true,
        data: subsonicResponse.searchResult3 as SubsonicSearchResult,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to search Subsonic library';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic search error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async getSong(songId: string): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      if (!songId || songId.trim() === '') {
        throw new SubsonicError('Invalid song ID provided', 'INVALID_SONG_ID');
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      // Build the getSong endpoint URL
      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        id: songId,
        f: 'json',
      });

      const apiUrl = `${serverUrl}/rest/getSong?${params.toString()}`;

      // Fetch song metadata
      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok' || !subsonicResponse.song) {
        throw new SubsonicError('Failed to parse song metadata', 'API_ERROR');
      }

      const song = subsonicResponse.song as SubsonicSong;

      if (!song) {
        throw new SubsonicError('Failed to parse song metadata', 'API_ERROR');
      }

      return {
        success: true,
        data: song,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to fetch song metadata';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic getSong error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async getAlbum(albumId: string): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      if (!albumId || albumId.trim() === '') {
        throw new SubsonicError(
          'Invalid album ID provided',
          'INVALID_ALBUM_ID',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      // Build the getSong endpoint URL
      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        id: albumId,
        f: 'json',
      });

      const apiUrl = `${serverUrl}/rest/getAlbum?${params.toString()}`;

      console.log(`Subsonic: Fetching album for ${albumId}`);

      // Fetch song metadata
      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok' || !subsonicResponse.album) {
        throw new SubsonicError('Failed to parse album metadata', 'API_ERROR');
      }

      console.log(
        `Subsonic: Retrieved album "${subsonicResponse.album.name}" by ${subsonicResponse.album.artist}`,
      );

      return {
        success: true,
        data: subsonicResponse.album,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to fetch song metadata';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic getSong error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async reportPlayback(
    songId: string,
    position: number,
    state: 'starting' | 'playing' | 'paused' | 'stopped',
  ): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      if (!songId || songId.trim() === '') {
        throw new SubsonicError('Invalid song ID provided', 'INVALID_SONG_ID');
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        mediaId: songId,
        mediaType: 'song',
        position: position.toString(),
        ignoreScrobble: 'false',
        state,
        f: 'json',
      });

      const apiUrl = `${serverUrl}/rest/reportPlayback?${params.toString()}`;

      // Report playback position
      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok') {
        throw new SubsonicError(
          'Failed to report playback position',
          'API_ERROR',
        );
      }

      return {
        success: true,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to report playback position';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic reportPlayback error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async getArtist(artistId: string): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      if (!artistId || artistId.trim() === '') {
        throw new SubsonicError(
          'Invalid artist ID provided',
          'INVALID_ARTIST_ID',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      // Build the getArtist endpoint URL
      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        id: artistId,
        f: 'json',
      });

      const apiUrl = `${serverUrl}/rest/getArtist?${params.toString()}`;

      console.log(`Subsonic: Fetching artist for ${artistId}`);

      // Fetch artist metadata
      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok' || !subsonicResponse.artist) {
        throw new SubsonicError('Failed to parse artist metadata', 'API_ERROR');
      }

      console.log(
        `Subsonic: Retrieved artist "${subsonicResponse.artist.name}"`,
      );

      return {
        success: true,
        data: subsonicResponse.artist,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to fetch artist metadata';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic getArtist error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async getPlaylists(): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      // Build the getPlaylists endpoint URL
      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        f: 'json',
      });

      const apiUrl = `${serverUrl}/rest/getPlaylists?${params.toString()}`;

      // Fetch playlist metadata
      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok' || !subsonicResponse.playlists) {
        throw new SubsonicError(
          'Failed to parse playlist metadata',
          'API_ERROR',
        );
      }

      return {
        success: true,
        data: subsonicResponse.playlists.playlist,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Failed to fetch playlists';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic getPlaylists error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async getPlaylist(playlistId: string): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        id: playlistId,
        f: 'json',
      });

      const apiUrl = `${serverUrl}/rest/getPlaylist?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok' || !subsonicResponse.playlist) {
        throw new SubsonicError('Failed to fetch playlist', 'API_ERROR');
      }

      return {
        success: true,
        data: subsonicResponse.playlist,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Failed to fetch playlist';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic getPlaylist error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async createPlaylist(
    name: string,
    songIds: string[],
  ): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        name,
        f: 'json',
      });

      songIds.forEach(id => params.append('songId', id));

      const apiUrl = `${serverUrl}/rest/createPlaylist?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok') {
        throw new SubsonicError('Failed to create playlist', 'API_ERROR');
      }

      return {
        success: true,
        data: subsonicResponse.playlist,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Failed to create playlist';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic createPlaylist error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async deletePlaylist(playlistId: string): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        id: playlistId,
        f: 'json',
      });

      const apiUrl = `${serverUrl}/rest/deletePlaylist?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok') {
        throw new SubsonicError('Failed to delete playlist', 'API_ERROR');
      }

      return {
        success: true,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Failed to delete playlist';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic deletePlaylist error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async updatePlaylist(
    playlistId: string,
    name?: string,
    comment?: string,
  ): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        playlistId,
        f: 'json',
      });

      if (name) params.append('name', name);
      if (comment) params.append('comment', comment);

      const apiUrl = `${serverUrl}/rest/updatePlaylist?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok') {
        throw new SubsonicError('Failed to update playlist', 'API_ERROR');
      }

      return {
        success: true,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Failed to update playlist';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic updatePlaylist error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  private credentialsStatusSnapshot(): {
    configured: boolean;
    username?: string;
  } {
    if (!this.credentials) {
      return { configured: false };
    }
    return { configured: true, username: this.credentials.username };
  }

  private emitCredentialsChanged() {
    const status = this.credentialsStatusSnapshot();
    this.credentialsChangedCallbacks.forEach(cb => cb(status));
  }

  onCredentialsChanged(
    callback: (status: { configured: boolean; username?: string }) => void,
  ): () => void {
    this.credentialsChangedCallbacks.add(callback);
    callback(this.credentialsStatusSnapshot());
    return () => {
      this.credentialsChangedCallbacks.delete(callback);
    };
  }

  async replacePlaylistSongs(
    playlistId: string,
    songIds: string[],
  ): Promise<SubsonicCommandResult> {
    try {
      // For createPlaylist with an existing id, it replaces the songs
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        playlistId,
        f: 'json',
      });

      songIds.forEach(id => params.append('songId', id));

      const apiUrl = `${serverUrl}/rest/createPlaylist?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok') {
        throw new SubsonicError('Failed to update playlist songs', 'API_ERROR');
      }

      return {
        success: true,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to update playlist songs';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic replacePlaylistSongs error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async getStarred(): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        f: 'json',
      });

      const apiUrl = `${serverUrl}/rest/getStarred?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok') {
        throw new SubsonicError('Failed to fetch starred items', 'API_ERROR');
      }

      return {
        success: true,
        data: subsonicResponse.starred || {},
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Failed to fetch starred items';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic getStarred error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async star(options: {
    id?: string;
    artistId?: string;
    albumId?: string;
  }): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        f: 'json',
      });

      if (options.id) params.append('id', options.id);
      if (options.artistId) params.append('artistId', options.artistId);
      if (options.albumId) params.append('albumId', options.albumId);

      const apiUrl = `${serverUrl}/rest/star?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      if (response.ok) {
        const res = await response.json();
        const subsonicResponse = res['subsonic-response'];

        if (subsonicResponse.status !== 'ok') {
          throw new SubsonicError('Failed to star item', 'API_ERROR');
        }

        return {
          success: true,
        };
      }
      return {
        success: false,
      }
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Failed to star item';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic star error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  async unstar(options: {
    id?: string;
    artistId?: string;
    albumId?: string;
  }): Promise<SubsonicCommandResult> {
    try {
      if (!this.credentials) {
        throw new SubsonicError(
          'Subsonic credentials not configured',
          'NO_CREDENTIALS',
        );
      }

      const { serverUrl, username, hashedPassword, passwordSalt } =
        this.credentials;

      const params = new URLSearchParams({
        u: username,
        t: hashedPassword,
        s: passwordSalt,
        c: this.config.clientName,
        v: this.config.apiVersion,
        f: 'json',
      });

      if (options.id) params.append('id', options.id);
      if (options.artistId) params.append('artistId', options.artistId);
      if (options.albumId) params.append('albumId', options.albumId);

      const apiUrl = `${serverUrl}/rest/unstar?${params.toString()}`;

      const response = await fetchJsonChecked(apiUrl);
      const res = await response.json();
      const subsonicResponse = res['subsonic-response'];

      if (subsonicResponse.status !== 'ok') {
        throw new SubsonicError('Failed to unstar item', 'API_ERROR');
      }

      return {
        success: true,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Failed to unstar item';
      const subsonicError =
        error instanceof SubsonicError
          ? error
          : new SubsonicError(errorMessage, 'API_ERROR');

      console.error('Subsonic unstar error:', subsonicError);

      return {
        success: false,
        error: subsonicError.message,
      };
    }
  }

  /**
   * Register a window to receive state updates
   */
  registerWindow(windowId: number): void {
    this.registeredWindows.add(windowId);
  }

  /**
   * Unregister a window
   */
  unregisterWindow(windowId: number): void {
    this.registeredWindows.delete(windowId);
  }

  /**
   * Cleanup resources
   */
  dispose(): void {
    this.registeredWindows.clear();
    this.stopNavidromeTokenRefresh();
    this.appStateSubscription.remove();
  }
}
