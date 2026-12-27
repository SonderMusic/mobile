# Graph Report - SonderMobile  (2026-12-26)

## Corpus Check
- 253 files · ~191,118 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 167 file(s) not represented in the graph (top: .ttf 128, .xml 18, (none) 5)

## Summary
- 2175 nodes · 6398 edges · 114 communities (68 shown, 46 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 85 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `ca1e894b`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- apple-music.ts
- TouchableScale
- SubsonicService
- LocalMediaModule.kt
- MainApplication
- custom-alert-api.ts
- UsbAudioModule
- metadata.ts
- dependencies
- useAppTheme
- aurora-background.tsx
- package.json
- playlist.tsx
- ISubsonicService
- react
- search.tsx
- CdmModule
- local-media-store.ts
- spotify-service.ts
- SubsonicAPI
- CodecCatalog
- changelog.tsx
- audioCacheService
- pixabay-service.ts
- audio-cache-store.ts
- favicon-animation.ts
- BtCodecModule.kt
- App.tsx
- audio-player-context.tsx
- useBitPerfectAura.ts
- scanner.ts
- devDependencies
- transfer-review.tsx
- downloadManager
- album.tsx
- spotify-auth.ts
- transcoding.ts
- .application
- SubsonicSong
- SystemUiModule
- systemUi.ts
- library.test.tsx
- STORES
- CodecUtil
- MainActivity.kt
- sonder-remote.ts
- now_playing.tsx
- download-manager.ts
- upload-patterns.ts
- useScreenCornerRadius.test.tsx
- lyrics.ts
- prefetch-worker.ts
- matching-engine.ts
- offlineModeService
- offline-collections.test.tsx
- .buildConfig
- .runFallbackTick
- subsonic-playback-cleanup.test.tsx
- getItem
- audio-cache-errors.ts
- sleep-timer-context.tsx
- SubsonicError
- .runFallbackTick
- Development
- ScreenCornerRadiusModule.kt
- useBitPerfectAura.test.tsx
- A2dpCodecMethods.kt
- BluetoothCodecStatusCompat
- Dynamic workflows with `run_workflow`
- about.tsx
- btCodec.ts
- settings.test.tsx
- tailwind-gradient.ts
- CodecConfigFactory
- index.js
- scripts
- screens/library.tsx
- metro.config.js
- tsconfig.json
- usePlaybackTarget.ts
- react-native-video.js
- utils/local-media.ts
- AGENTS.md
- react-native-mmkv.js
- react-test-renderer
- env.d.ts
- PIXABAY_API_KEY
- types/subsonic.ts
- viewmanager
- eslint.config.js
- Callback
- LocalMediaPackage.kt
- engines
- ScreenCornerRadiusPackage.kt
- SystemUiPackage.kt
- UsbAudioPackage.kt
- blurred-spots-background.tsx
- blurred-artwork-background.tsx
- NetworkState
- .onCreate
- ServiceListener

## God Nodes (most connected - your core abstractions)
1. `useAppTheme()` - 127 edges
2. `react` - 105 edges
3. `react-native` - 96 edges
4. `SubsonicService` - 73 edges
5. `useAudioPlayer()` - 60 edges
6. `SubsonicSong` - 60 edges
7. `getItem()` - 60 edges
8. `setItem()` - 55 edges
9. `AppText()` - 54 edges
10. `Alert` - 52 edges

## Surprising Connections (you probably didn't know these)
- `provideTheme()` --indirect_call--> `useAppTheme()`  [INFERRED]
  __tests__/appearance-settings.test.tsx → src/contexts/theme-context.tsx
- `provideSubsonic()` --indirect_call--> `useSubsonic()`  [INFERRED]
  __tests__/settings.test.tsx → src/contexts/subsonic-context.tsx
- `Consumer()` --calls--> `useAudioPlayer()`  [EXTRACTED]
  __tests__/audio-player-login.test.tsx → src/contexts/audio-player-context.tsx
- `serveBuffer()` --indirect_call--> `readFileBase64()`  [INFERRED]
  __tests__/local-media.test.ts → src/services/local-media/fs.ts
- `mount()` --calls--> `StorageSettingsScreen()`  [EXTRACTED]
  __tests__/storage-settings.test.tsx → src/screens/settings/storage.tsx

## Import Cycles
- 3-file cycle: `src/services/download-manager.ts -> src/utils/subsonic.ts -> src/services/subsonic-service.ts -> src/services/download-manager.ts`

## Communities (114 total, 46 thin omitted)

### Community 0 - "apple-music.ts"
Cohesion: 0.06
Nodes (82): react-native-video, CanvasArtworkView(), CanvasArtworkViewProps, KeyedCandidates, KeyedIndex, UseCanvasArtworkOptions, UseCanvasArtworkResult, albumIdFromUrl() (+74 more)

### Community 1 - "TouchableScale"
Cohesion: 0.08
Nodes (42): @react-native-documents/picker, @react-navigation/native-stack, Logo(), SonderIconProps, AnimatedPressable, TouchableScale(), TouchableScaleProps, useAppSetup() (+34 more)

### Community 2 - "SubsonicService"
Cohesion: 0.09
Nodes (4): generateSalt(), md5(), SubsonicService, TranscodingFormat

### Community 5 - "custom-alert-api.ts"
Cohesion: 0.07
Nodes (37): AlertProvider(), AlertButton, AlertButtonStyle, AlertOptions, AlertPromptKeyboardType, AlertPromptType, AlertState, getSnapshot() (+29 more)

### Community 7 - "metadata.ts"
Cohesion: 0.12
Nodes (43): applyVorbisComments(), ascii(), Atom, decodeBase64(), decodeEncodedText(), decodeLatin1(), decodeUtf16(), decodeUtf8() (+35 more)

### Community 8 - "dependencies"
Cohesion: 0.05
Nodes (41): dependencies, @dablulite/rn-audio-stream, https, lucide-react-native, radio-browser-api, react, react-native, react-native-app-auth (+33 more)

### Community 9 - "useAppTheme"
Cohesion: 0.08
Nodes (39): radio-browser-api, AlbumCarousel(), AlbumCarouselProps, ExtendedAlbum, CardSkeleton(), CardSkeletonProps, CarouselSkeleton(), CarouselSkeletonProps (+31 more)

### Community 10 - "aurora-background.tsx"
Cohesion: 0.08
Nodes (34): Animated, BlankScreen(), AURORA, AuroraBackground(), AuroraBackgroundProps, DARK, ExpandedStop, expandRepeating() (+26 more)

### Community 11 - "package.json"
Cohesion: 0.05
Nodes (39): description, @react-native/typescript-config, name, private, @babel/core, @babel/eslint-parser, babel-plugin-module-resolver, babel-plugin-react-compiler (+31 more)

### Community 12 - "playlist.tsx"
Cohesion: 0.12
Nodes (45): react-native-svg, AlbumCard(), Alert, DownloadButton(), styles, FlyoutAction, FlyoutContext, FlyoutContextValue (+37 more)

### Community 14 - "react"
Cohesion: 0.11
Nodes (37): lucide-react-native, react, react-native, react-native-keyboard-controller, react-native-linear-gradient, react-native-paper, react-native-safe-area-context, @react-navigation/native (+29 more)

### Community 15 - "search.tsx"
Cohesion: 0.16
Nodes (16): CommonAdvancedNavigator(), RootStackParamList, ScreenComponentType, CommonStackNavigator(), CuratedCollection, CurationsContext, CurationsContextType, AlbumListScreen() (+8 more)

### Community 18 - "local-media-store.ts"
Cohesion: 0.13
Nodes (30): react-native-nitro-sqlite, LocalMediaProvider(), clearLocalMediaDatabase(), countTracks(), deleteMissingTracks(), getConnection(), getFolders(), getTrackFingerprints() (+22 more)

### Community 19 - "spotify-service.ts"
Cohesion: 0.13
Nodes (25): fetchFollowedArtists(), fetchFullLibrary(), fetchLikedTracks(), fetchPlaylists(), fetchPlaylistTracks(), fetchSavedAlbums(), FollowedArtistsResponse, mapAlbum() (+17 more)

### Community 21 - "CodecCatalog"
Cohesion: 0.18
Nodes (3): CodecCatalog, CodecEntry, CodecIdentity

### Community 22 - "changelog.tsx"
Cohesion: 0.20
Nodes (15): ChangelogScreen(), FilterType, ChangelogData, ChangelogItem, ChangelogItemType, ChangelogRelease, RootParamList, RootStackParamList (+7 more)

### Community 23 - "audioCacheService"
Cohesion: 0.13
Nodes (5): audioCacheService, isExpectedAudioMime(), CacheMetadata, ChunkedStreamOptions, SubsonicCredentials

### Community 24 - "pixabay-service.ts"
Cohesion: 0.15
Nodes (24): getLocalGenreImage(), useGenreImages(), buildPixabaySearchUrl(), CachedGenreImage, fetchGenreImage(), GENRE_ALIASES, GenreImage, GenreImageCache (+16 more)

### Community 25 - "audio-cache-store.ts"
Cohesion: 0.10
Nodes (28): AudioCacheProvider(), AudioCacheProviderProps, useAudioCache(), AudioFileInfo, PrefetchWorkerOptions, DEFAULT_CACHE_CONFIG, DEFAULT_NETWORK_STATE, DEFAULT_PREFETCH_CONFIG (+20 more)

### Community 26 - "favicon-animation.ts"
Cohesion: 0.15
Nodes (23): ProbeResult, useAnimatedFavicon(), UseAnimatedFaviconResult, CachedProbe, cacheKey(), detectAnimatedFavicon(), readCachedFaviconAnimation(), readProbeBytes() (+15 more)

### Community 28 - "App.tsx"
Cohesion: 0.09
Nodes (33): react-native-reanimated, @shopify/react-native-skia, App(), AppContent(), AppShell(), MainContent(), navigationRef, PlaybackAura() (+25 more)

### Community 29 - "audio-player-context.tsx"
Cohesion: 0.08
Nodes (37): @dablulite/rn-audio-stream, AudioPlayerStore, bootstrapAudioPlayer(), CastDevicesCb, castDevicesSubs, CastSessionEndCb, castSessionEndSubs, CastSessionStartCb (+29 more)

### Community 30 - "useBitPerfectAura.ts"
Cohesion: 0.12
Nodes (26): BitPerfectLabel(), BitPerfectCelebration, BitPerfectCelebrationContext, BitPerfectCelebrationProvider(), useBitPerfectCelebration(), USB_EVENTS, useBitPerfectAura(), AURA_COOLDOWN_MS (+18 more)

### Community 31 - "scanner.ts"
Cohesion: 0.13
Nodes (24): setFolderScanned(), DirectoryEntry, isContentUri(), listDirectory(), NativeLocalMediaModule, readFileBase64(), toFileUri(), toFsPath() (+16 more)

### Community 32 - "devDependencies"
Cohesion: 0.08
Nodes (25): devDependencies, @babel/core, @babel/eslint-parser, babel-plugin-module-resolver, babel-plugin-react-compiler, @babel/preset-env, @babel/runtime, eslint (+17 more)

### Community 33 - "transfer-review.tsx"
Cohesion: 0.14
Nodes (27): AppThemeColors, CandidateRow(), ExpandedItem(), ItemRow(), ProgressBar(), STAGE_LABELS, statusColor(), statusLabel() (+19 more)

### Community 35 - "album.tsx"
Cohesion: 0.24
Nodes (15): DownloadButtonProps, cancelPendingProgressPersist(), getAccountStorageKey(), lastProgressUpdateAt, OfflineDownloadState, persistNow(), persistSnapshot(), reconcileDownloadState() (+7 more)

### Community 36 - "spotify-auth.ts"
Cohesion: 0.13
Nodes (23): react-native-app-auth, authorizeSpotify(), clearSpotifyTokens(), getSpotifyAuthConfig(), getSpotifyTokens(), getValidSpotifyToken(), isSpotifyTokenExpired(), refreshSpotifyToken() (+15 more)

### Community 37 - "transcoding.ts"
Cohesion: 0.11
Nodes (15): AudioSettingsScreen(), formatLabel(), parseNavidromeToken(), createTranscodingProfileId(), isLowTranscodingBitrate(), isTranscodingFormat(), LOW_TRANSCODING_BITRATES, LowTranscodingBitrate (+7 more)

### Community 38 - ".application"
Cohesion: 0.12
Nodes (7): AppDelegate, ReactNativeDelegate, React, React_RCTAppDelegate, React_RCTLinking, ReactAppDependencyProvider, UIKit

### Community 39 - "SubsonicSong"
Cohesion: 0.23
Nodes (13): artistKeyOf(), AutoplayOptions, buildCandidatePool(), DEFAULT_OPTIONS, diversifyByArtist(), fillWithFallback(), generateAutoplayQueue(), genreOf() (+5 more)

### Community 41 - "systemUi.ts"
Cohesion: 0.15
Nodes (12): BluetoothOutput, CarHomeScreen(), BLUETOOTH_PERMISSION_GRANTED_EVENT, BluetoothAudioDevice, BluetoothDevicesResult, ConnectBluetoothResult, NetworkType, SystemUi (+4 more)

### Community 42 - "library.test.tsx"
Cohesion: 0.12
Nodes (15): downloadedList(), downloadedSong(), harness(), mockGetAlbum, mockGetPlaylist, mockNavigate, mockNetwork, mockOpenFlyout (+7 more)

### Community 43 - "STORES"
Cohesion: 0.22
Nodes (7): react-test-renderer, react-test-renderer, clearNativeQueue, Consumer(), setQueue, song, stop

### Community 46 - "sonder-remote.ts"
Cohesion: 0.15
Nodes (24): react-native-vision-camera, RemoteSettings(), read(), scan(), Scanner(), connect(), refresh(), Desktop (+16 more)

### Community 47 - "now_playing.tsx"
Cohesion: 0.26
Nodes (18): BlurredArtworkBackground(), useBluetoothOutput(), useCanvasArtwork(), useRemoteArtwork(), CastScreen(), formatTime(), HistoryItem(), LyricsScreen() (+10 more)

### Community 48 - "download-manager.ts"
Cohesion: 0.19
Nodes (13): react-native-fs, DownloadJob, getAccountKey(), getAccountOfflineDir(), getArtworkDir(), getArtworkFilePath(), getAudioDir(), getAudioFilePath() (+5 more)

### Community 49 - "upload-patterns.ts"
Cohesion: 0.36
Nodes (7): AudioMetadata, TrackMetadata, DEFAULT_UPLOAD_PATTERN, resolveUploadSubdir(), sanitizeSegment(), sanitizeUploadSubdir(), tokenValue()

### Community 50 - "useScreenCornerRadius.test.tsx"
Cohesion: 0.20
Nodes (12): useScreenCornerRadius(), getScreenCornerRadii(), getScreenCornerRadius(), ScreenCornerRadii, ScreenCornerRadiusNativeModule, getCornerRadii, unsupportedRadii, mount() (+4 more)

### Community 51 - "lyrics.ts"
Cohesion: 0.18
Nodes (17): AudioPlayerContextType, AlbumArtResult, artworkCache, fetchAlbumArt(), fetchAlbumArtDeezer(), fetchLyrics(), fetchLyricsLRCLIB(), fetchTrackData() (+9 more)

### Community 53 - "matching-engine.ts"
Cohesion: 0.21
Nodes (20): artistScore(), cacheKey(), classifyMatch(), durationScore(), EXACT_MATCH_THRESHOLD, FUZZY_MATCH_THRESHOLD, getCachedMapping(), normalizeName() (+12 more)

### Community 54 - "offlineModeService"
Cohesion: 0.17
Nodes (7): OfflineModeActions, offlineModeService, OfflineModeState, SubsonicSong, performCacheMaintenance(), AutoplayQueueItem, WeightedSeed

### Community 55 - "offline-collections.test.tsx"
Cohesion: 0.17
Nodes (11): collection(), downloadedSong(), harness(), mockGetAlbum, mockGetPlaylist, mockPlaySong, NetworkState, NetworkTestContext (+3 more)

### Community 58 - "subsonic-playback-cleanup.test.tsx"
Cohesion: 0.27
Nodes (7): SubsonicProvider(), clearQueue, Consumer(), credentialListeners, CredentialsListener, mount(), tree()

### Community 59 - "getItem"
Cohesion: 0.08
Nodes (40): zustand, AppSetupContext, AppSetupContextType, AppSetupProvider(), FavouritesContext, FavouritesContextType, FavouritesProviderProps, HistoryContext (+32 more)

### Community 60 - "audio-cache-errors.ts"
Cohesion: 0.18
Nodes (7): AudioCacheError, CACHE_RETRY_CONFIG, CacheHealthReport, CacheRecoveryResult, createCacheErrorBoundary(), handleStreamError(), verifyAndRepairCache()

### Community 61 - "sleep-timer-context.tsx"
Cohesion: 0.26
Nodes (10): createInactiveState(), SleepTimerContext, SleepTimerContextType, sleepTimerOptions, SleepTimerProvider(), SleepTimerState, SLEEP_TIMER_MINUTE_OPTIONS, SleepTimerMinuteOption (+2 more)

### Community 62 - "SubsonicError"
Cohesion: 0.22
Nodes (3): fetchJsonChecked(), SubsonicCommandResult, SubsonicError

### Community 64 - "Development"
Cohesion: 0.17
Nodes (11): Checks, Development, Getting started, Install dependencies, More ways to listen, Music in Sonder, Pixabay genre artwork (optional), Prerequisites (+3 more)

### Community 66 - "useBitPerfectAura.test.tsx"
Cohesion: 0.13
Nodes (14): changeSong(), directUsb, matchingCodec, mismatchingCodec, mount(), providePlayer(), readCodec, readPlayer (+6 more)

### Community 69 - "Dynamic workflows with `run_workflow`"
Cohesion: 0.20
Nodes (9): Agents that keep their context, Behavior to know, Calling tools from the script, Dynamic workflows with `run_workflow`, Example, Primitives, Reading earlier conversation steps, Script rules (+1 more)

### Community 70 - "about.tsx"
Cohesion: 0.29
Nodes (7): WORDMARK_PATH, WORDMARK_VIEWBOX, SonderWordmarkProps, Wordmark(), AboutSettingsScreen(), openPolicy(), policies

### Community 71 - "btCodec.ts"
Cohesion: 0.31
Nodes (8): ApplyCodecResult, CodecCapabilities, CodecCapability, findCodecByName(), getCodecType(), normalizeCodecName(), SongCodecParams, btCodecModule

### Community 72 - "settings.test.tsx"
Cohesion: 0.22
Nodes (5): version, SettingsNavigator(), mockGoBack, mockNavigate, provideSubsonic()

### Community 73 - "tailwind-gradient.ts"
Cohesion: 0.29
Nodes (7): COLOR_TOKENS, DEFAULT_CONFIG, DIRECTION_MAP, GradientPoint, resolveColorToken(), TailwindGradientConfig, tailwindGradientToConfig()

### Community 75 - "index.js"
Cohesion: 0.40
Nodes (4): displayName, name, react-native-quick-crypto, react-native-track-player

### Community 76 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, android, ios, lint, start, test

### Community 77 - "screens/library.tsx"
Cohesion: 0.12
Nodes (40): @react-native-community/netinfo, styles, TailwindGradientView(), TailwindGradientViewProps, TextPromptModal(), CARHOME_SLOT_COUNT, CarHomeSlotItem, CarHomeSlotsContext (+32 more)

### Community 78 - "metro.config.js"
Cohesion: 0.40
Nodes (3): config, { getDefaultConfig, mergeConfig }, @react-native/metro-config

### Community 79 - "tsconfig.json"
Cohesion: 0.40
Nodes (4): exclude, extends, include, @react-native/typescript-config

### Community 81 - "usePlaybackTarget.ts"
Cohesion: 0.33
Nodes (7): usePlaybackTarget(), currentTrack(), useRemote, artwork(), request, response(), View()

### Community 82 - "react-native-video.js"
Cohesion: 0.50
Nodes (3): React, Video, { View }

### Community 83 - "utils/local-media.ts"
Cohesion: 0.14
Nodes (15): localSongIdForUri(), albumIdFor(), artistIdFor(), getArtworkUri(), LOCAL_FILES_PLAYLIST_ID, LOCAL_FILES_PLAYLIST_NAME, LOCAL_MEDIA_ENABLED_KEY, LOCAL_MEDIA_LAST_SCAN_KEY (+7 more)

### Community 86 - "react-test-renderer"
Cohesion: 0.20
Nodes (8): ThemeOption, AppearanceSettingsScreen(), ThemePreview(), mockGoBack, mount(), provideTheme(), setPureBlack, setThemeOption

### Community 100 - "types/subsonic.ts"
Cohesion: 0.12
Nodes (19): LibraryContextType, DEFAULT_SUBSONIC_CONFIG, SubsonicAlbumList, SubsonicApiResponse, SubsonicArtistRef, SubsonicChannel, SubsonicChannels, SubsonicConfig (+11 more)

### Community 102 - "eslint.config.js"
Cohesion: 0.50
Nodes (3): eslint, eslint-plugin-react-hooks, @react-native/eslint-config

### Community 109 - "blurred-spots-background.tsx"
Cohesion: 0.50
Nodes (4): BlurredSpotsBackground(), BlurredSpotsBackgroundProps, mulberry32(), Spot

### Community 110 - "blurred-artwork-background.tsx"
Cohesion: 0.50
Nodes (3): BlurredArtworkBackgroundProps, EDGE_OVERDRAW, styles

## Knowledge Gaps
- **36 isolated node(s):** `UIKit`, `React`, `React_RCTAppDelegate`, `React_RCTLinking`, `ReactAppDependencyProvider` (+31 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 705 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **46 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AppShell()` connect `App.tsx` to `spotify-auth.ts`, `useAppTheme`, `playlist.tsx`, `react`, `CdmModule`, `getItem`, `audio-player-context.tsx`?**
  _High betweenness centrality (0.256) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `useAudioPlayer()` (e.g. with `storage-settings.test.tsx` and `subsonic-playback-cleanup.test.tsx`) actually correct?**
  _`useAudioPlayer()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `UIKit`, `React`, `React_RCTAppDelegate` to the rest of the system?**
  _36 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `apple-music.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06124357176250585 - nodes in this community are weakly interconnected._
- **Why does `CdmModule` connect `CdmModule` to `SystemUiModule.kt`, `MainApplication`, `Callback`?**
  _High betweenness centrality (0.236) - this node is a cross-community bridge._
- **Should `TouchableScale` be split into smaller, more focused modules?**
  _Cohesion score 0.08458646616541353 - nodes in this community are weakly interconnected._
- **Why does `react-native` connect `react` to `apple-music.ts`, `TouchableScale`, `custom-alert-api.ts`, `useAppTheme`, `aurora-background.tsx`, `package.json`, `playlist.tsx`, `search.tsx`, `local-media-store.ts`, `changelog.tsx`, `audio-cache-store.ts`, `App.tsx`, `audio-player-context.tsx`, `useBitPerfectAura.ts`, `scanner.ts`, `transfer-review.tsx`, `systemUi.ts`, `sonder-remote.ts`, `now_playing.tsx`, `useScreenCornerRadius.test.tsx`, `getItem`, `useBitPerfectAura.test.tsx`, `about.tsx`, `btCodec.ts`, `settings.test.tsx`, `index.js`, `screens/library.tsx`, `react-native-video.js`, `react-test-renderer`, `types/subsonic.ts`, `blurred-spots-background.tsx`, `blurred-artwork-background.tsx`?**
  _High betweenness centrality (0.161) - this node is a cross-community bridge._