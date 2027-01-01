# Graph Report - SonderMobile  (2026-12-31)

## Corpus Check
- 270 files · ~221,104 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 174 file(s) not represented in the graph (top: .ttf 131, .xml 18, (none) 7)

## Summary
- 2368 nodes · 6856 edges · 125 communities (77 shown, 48 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 98 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `2dc38be6`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- canvas/index.ts
- react
- SubsonicService
- changelog.test.tsx
- MainApplication
- screens/library.tsx
- UsbAudioModule
- metadata.ts
- dependencies
- useAppTheme
- aurora-background.tsx
- package.json
- favicon-animation.ts
- ISubsonicService
- gsap.min.js
- library.test.tsx
- CdmModule
- SystemUiModule.kt
- local-media-store.ts
- spotify-service.ts
- SubsonicAPI
- CodecCatalog
- getItem
- audioCacheService
- pixabay-service.ts
- useAppTheme
- TranscodingDiscovery
- BtCodecModule.kt
- App.tsx
- download-manager.ts
- useBitPerfectAura.ts
- scanner.ts
- devDependencies
- transfer-service.ts
- downloadManager
- offline-downloads-store.ts
- spotify-auth.ts
- useBitPerfectAura.test.tsx
- .application
- SubsonicSong
- SystemUiModule
- car-home.tsx
- apple-music.ts
- AudioOutputsModule
- CodecUtil
- MainActivity.kt
- now_playing.tsx
- audio-player-context.tsx
- transcoding.ts
- upload-patterns.ts
- useScreenCornerRadius.test.tsx
- tidal.ts
- prefetch-worker.ts
- matching-engine.ts
- offlineModeService
- offline-collections.test.tsx
- .buildConfig
- .runFallbackTick
- audio-cache-store.ts
- custom-alert-api.ts
- audio-cache-errors.ts
- sleep-timer-context.tsx
- SubsonicError
- .onReceive
- Development
- subsonic-playback-cleanup.test.tsx
- bitPerfectCelebration.test.tsx
- A2dpCodecMethods.kt
- BluetoothCodecStatusCompat
- Dynamic workflows with `run_workflow`
- prepare-audio.cjs
- audio-player-login.test.tsx
- settings.test.tsx
- bottom-aura.tsx
- CodecConfigFactory
- r
- scripts
- flyout-menu.tsx
- metro.config.js
- tsconfig.json
- readCanvasCache
- album-card.tsx
- utils/local-media.ts
- AGENTS.md
- react-native-mmkv.js
- Callback
- env.d.ts
- PIXABAY_API_KEY
- types/subsonic.ts
- viewmanager
- animated-image.test.ts
- CdmPackage.kt
- LocalMediaPackage.kt
- engines
- ScreenCornerRadiusPackage.kt
- SystemUiPackage.kt
- UsbAudioPackage.kt
- useCanvasArtwork.ts
- cast-handoff.test.ts
- LocalMediaModule.kt
- ScreenCornerRadiusModule.kt
- Tween
- t
- ja
- ae
- v
- react-native-vision-camera
- Sonder • the record that travels
- Mc
- react-native-video.js
- composition-brief.md
- Vb
- Wb

## God Nodes (most connected - your core abstractions)
1. `useAppTheme()` - 129 edges
2. `react` - 108 edges
3. `react-native` - 99 edges
4. `SubsonicService` - 73 edges
5. `getItem()` - 62 edges
6. `useAudioPlayer()` - 60 edges
7. `SubsonicSong` - 60 edges
8. `TouchableScale()` - 57 edges
9. `setItem()` - 57 edges
10. `Alert` - 56 edges

## Surprising Connections (you probably didn't know these)
- `provideSubsonic()` --indirect_call--> `useSubsonic()`  [INFERRED]
  __tests__/settings.test.tsx → src/contexts/subsonic-context.tsx
- `provideTheme()` --indirect_call--> `useAppTheme()`  [INFERRED]
  __tests__/appearance-settings.test.tsx → src/contexts/theme-context.tsx
- `Consumer()` --calls--> `useAudioPlayer()`  [EXTRACTED]
  __tests__/audio-player-login.test.tsx → src/contexts/audio-player-context.tsx
- `serveBuffer()` --indirect_call--> `readFileBase64()`  [INFERRED]
  __tests__/local-media.test.ts → src/services/local-media/fs.ts
- `mount()` --indirect_call--> `getItem()`  [INFERRED]
  __tests__/subsonic-playback-cleanup.test.tsx → src/utils/storage.ts

## Import Cycles
- 3-file cycle: `src/services/download-manager.ts -> src/utils/subsonic.ts -> src/services/subsonic-service.ts -> src/services/download-manager.ts`

## Communities (125 total, 48 thin omitted)

### Community 0 - "canvas/index.ts"
Cohesion: 0.12
Nodes (28): useCanvasArtwork(), CacheEntry, CANVAS_CACHE_TTL_MS, CANVAS_NEGATIVE_TTL_MS, CANVAS_PROVEN_TTL_MS, readProvenCanvas(), writeProvenCanvas(), albumsMatch() (+20 more)

### Community 1 - "react"
Cohesion: 0.07
Nodes (81): lucide-react-native, react, react-native, @react-native-documents/picker, react-native-keyboard-controller, react-native-paper, react-native-reanimated, react-native-safe-area-context (+73 more)

### Community 2 - "SubsonicService"
Cohesion: 0.10
Nodes (3): generateSalt(), md5(), SubsonicService

### Community 3 - "changelog.test.tsx"
Cohesion: 0.17
Nodes (18): ChangelogScreen(), FilterType, ChangelogData, ChangelogItem, ChangelogItemType, ChangelogRelease, getReleaseForVersion(), loadChangelog() (+10 more)

### Community 5 - "screens/library.tsx"
Cohesion: 0.10
Nodes (67): @react-native-community/netinfo, CommonAdvancedNavigator(), Alert, DownloadButton(), FlyoutTrigger(), useFlyout(), TextPromptModal(), useAudioPlayer() (+59 more)

### Community 7 - "metadata.ts"
Cohesion: 0.11
Nodes (46): applyVorbisComments(), ascii(), Atom, decodeBase64(), decodeEncodedText(), decodeLatin1(), decodeUtf16(), decodeUtf8() (+38 more)

### Community 8 - "dependencies"
Cohesion: 0.05
Nodes (41): dependencies, @dablulite/rn-audio-stream, https, lucide-react-native, radio-browser-api, react, react-native, react-native-app-auth (+33 more)

### Community 9 - "useAppTheme"
Cohesion: 0.13
Nodes (22): AlbumCarousel(), CardSkeleton(), CardSkeletonProps, CarouselSkeleton(), CarouselSkeletonProps, styles, CommonStackNavigator(), FeaturedAlbum() (+14 more)

### Community 10 - "aurora-background.tsx"
Cohesion: 0.08
Nodes (32): Animated, AURORA, AuroraBackground(), AuroraBackgroundProps, DARK, ExpandedStop, expandRepeating(), GradientDefs() (+24 more)

### Community 11 - "package.json"
Cohesion: 0.05
Nodes (41): description, @react-native/typescript-config, name, private, @babel/core, @babel/eslint-parser, babel-plugin-module-resolver, babel-plugin-react-compiler (+33 more)

### Community 12 - "favicon-animation.ts"
Cohesion: 0.25
Nodes (16): ProbeResult, useAnimatedFavicon(), UseAnimatedFaviconResult, CachedProbe, cacheKey(), detectAnimatedFavicon(), readCachedFaviconAnimation(), readProbeBytes() (+8 more)

### Community 14 - "gsap.min.js"
Cohesion: 0.06
Nodes (17): fe(), Kd(), Ld(), ma(), Md(), na(), Nd(), oa() (+9 more)

### Community 15 - "library.test.tsx"
Cohesion: 0.12
Nodes (15): downloadedList(), downloadedSong(), harness(), mockGetAlbum, mockGetPlaylist, mockNavigate, mockNetwork, mockOpenFlyout (+7 more)

### Community 18 - "local-media-store.ts"
Cohesion: 0.15
Nodes (27): LocalMediaProvider(), clearLocalMediaDatabase(), countTracks(), deleteMissingTracks(), getConnection(), getFolders(), getTrackFingerprints(), getTracks() (+19 more)

### Community 19 - "spotify-service.ts"
Cohesion: 0.13
Nodes (25): fetchFollowedArtists(), fetchFullLibrary(), fetchLikedTracks(), fetchPlaylists(), fetchPlaylistTracks(), fetchSavedAlbums(), FollowedArtistsResponse, mapAlbum() (+17 more)

### Community 21 - "CodecCatalog"
Cohesion: 0.18
Nodes (3): CodecCatalog, CodecEntry, CodecIdentity

### Community 22 - "getItem"
Cohesion: 0.09
Nodes (29): AppSetupContext, AppSetupContextType, AppSetupProvider(), FavouritesContext, FavouritesContextType, FavouritesProvider(), FavouritesProviderProps, HistoryContext (+21 more)

### Community 23 - "audioCacheService"
Cohesion: 0.13
Nodes (4): audioCacheService, isExpectedAudioMime(), ChunkedStreamOptions, SubsonicCredentials

### Community 24 - "pixabay-service.ts"
Cohesion: 0.15
Nodes (24): getLocalGenreImage(), useGenreImages(), buildPixabaySearchUrl(), CachedGenreImage, fetchGenreImage(), GENRE_ALIASES, GenreImage, GenreImageCache (+16 more)

### Community 25 - "useAppTheme"
Cohesion: 0.06
Nodes (43): react-native-linear-gradient, BlurredSpotsBackground(), BlurredSpotsBackgroundProps, mulberry32(), Spot, Blank, Row(), TextPromptModalProps (+35 more)

### Community 28 - "App.tsx"
Cohesion: 0.09
Nodes (28): displayName, name, react-native-gesture-handler, react-native-quick-crypto, react-native-track-player, @react-navigation/bottom-tabs, @react-navigation/elements, App() (+20 more)

### Community 29 - "download-manager.ts"
Cohesion: 0.22
Nodes (13): react-native-fs, DownloadJob, getAccountKey(), getAccountOfflineDir(), getArtworkDir(), getArtworkFilePath(), getAudioDir(), getAudioFilePath() (+5 more)

### Community 30 - "useBitPerfectAura.ts"
Cohesion: 0.11
Nodes (30): BitPerfectCelebration, BitPerfectCelebrationContext, USB_EVENTS, useBitPerfectAura(), checkSync(), checkSync(), AURA_COOLDOWN_MS, AURA_DURATION_MS (+22 more)

### Community 31 - "scanner.ts"
Cohesion: 0.14
Nodes (23): markTrackSeen(), setFolderScanned(), upsertTrack(), DirectoryEntry, isContentUri(), listDirectory(), NativeLocalMediaModule, readFileBase64() (+15 more)

### Community 32 - "devDependencies"
Cohesion: 0.08
Nodes (25): devDependencies, @babel/core, @babel/eslint-parser, babel-plugin-module-resolver, babel-plugin-react-compiler, @babel/preset-env, @babel/runtime, eslint (+17 more)

### Community 33 - "transfer-service.ts"
Cohesion: 0.20
Nodes (22): cacheKey(), classifyMatch(), getCachedMapping(), setCachedMapping(), buildAlbumItem(), buildArtistItem(), buildPlaylistItem(), buildTrackItem() (+14 more)

### Community 35 - "offline-downloads-store.ts"
Cohesion: 0.24
Nodes (17): DownloadButtonProps, styles, cancelPendingProgressPersist(), getAccountStorageKey(), lastProgressUpdateAt, OfflineDownloadState, persistNow(), persistSnapshot() (+9 more)

### Community 36 - "spotify-auth.ts"
Cohesion: 0.13
Nodes (23): react-native-app-auth, authorizeSpotify(), clearSpotifyTokens(), getSpotifyAuthConfig(), getSpotifyTokens(), getValidSpotifyToken(), isSpotifyTokenExpired(), refreshSpotifyToken() (+15 more)

### Community 37 - "useBitPerfectAura.test.tsx"
Cohesion: 0.13
Nodes (14): changeSong(), directUsb, matchingCodec, mismatchingCodec, mount(), providePlayer(), readCodec, readPlayer (+6 more)

### Community 38 - ".application"
Cohesion: 0.12
Nodes (7): AppDelegate, ReactNativeDelegate, React, React_RCTAppDelegate, React_RCTLinking, ReactAppDependencyProvider, UIKit

### Community 39 - "SubsonicSong"
Cohesion: 0.25
Nodes (12): artistKeyOf(), AutoplayOptions, buildCandidatePool(), DEFAULT_OPTIONS, diversifyByArtist(), fillWithFallback(), generateAutoplayQueue(), genreOf() (+4 more)

### Community 41 - "car-home.tsx"
Cohesion: 0.11
Nodes (22): openSwitcher(), useAudioOutputs(), BluetoothOutput, useBluetoothOutput(), CarHomeScreen(), AudioOutput, ConnectedHeadset, describeOutputs() (+14 more)

### Community 42 - "apple-music.ts"
Cohesion: 0.26
Nodes (18): albumIdFromUrl(), __appleMusicInternals, asArray(), asObject(), authorizedGet(), AuthorizedResponse, EDITION_WORDS, EDITORIAL_VIDEO_KEYS (+10 more)

### Community 43 - "AudioOutputsModule"
Cohesion: 0.14
Nodes (3): AudioOutputsModule, ControllerCallback, RouteCallback

### Community 46 - "now_playing.tsx"
Cohesion: 0.06
Nodes (70): zustand, BlurredArtworkBackground(), BlurredArtworkBackgroundProps, EDGE_OVERDRAW, styles, CanvasArtworkView(), usePlaybackTarget(), useRemoteArtwork() (+62 more)

### Community 47 - "audio-player-context.tsx"
Cohesion: 0.10
Nodes (34): @dablulite/rn-audio-stream, AudioPlayerStore, CastDevicesCb, castDevicesSubs, CastSessionEndCb, castSessionEndSubs, CastSessionStartCb, castSessionStartSubs (+26 more)

### Community 48 - "transcoding.ts"
Cohesion: 0.11
Nodes (15): AudioSettingsScreen(), formatLabel(), parseNavidromeToken(), createTranscodingProfileId(), isLowTranscodingBitrate(), isTranscodingFormat(), LOW_TRANSCODING_BITRATES, LowTranscodingBitrate (+7 more)

### Community 49 - "upload-patterns.ts"
Cohesion: 0.36
Nodes (7): AudioMetadata, TrackMetadata, DEFAULT_UPLOAD_PATTERN, resolveUploadSubdir(), sanitizeSegment(), sanitizeUploadSubdir(), tokenValue()

### Community 50 - "useScreenCornerRadius.test.tsx"
Cohesion: 0.20
Nodes (12): useScreenCornerRadius(), getScreenCornerRadii(), getScreenCornerRadius(), ScreenCornerRadii, ScreenCornerRadiusNativeModule, getCornerRadii, unsupportedRadii, mount() (+4 more)

### Community 51 - "tidal.ts"
Cohesion: 0.21
Nodes (17): isWebPlayToken(), refreshToken(), asArray(), asObject(), findSearchSection(), formatTidalVideoUrl(), searchOnTidal(), stringValue() (+9 more)

### Community 52 - "prefetch-worker.ts"
Cohesion: 0.18
Nodes (4): prefetchWorker, PrefetchWorkerOptions, PrefetchConfig, PrefetchJob

### Community 53 - "matching-engine.ts"
Cohesion: 0.25
Nodes (15): artistScore(), CachedMapping, durationScore(), EXACT_MATCH_THRESHOLD, FUZZY_MATCH_THRESHOLD, normalizeName(), scoreAlbumCandidates(), scoreArtistCandidates() (+7 more)

### Community 54 - "offlineModeService"
Cohesion: 0.15
Nodes (9): OfflineModeActions, offlineModeService, OfflineModeState, NetworkState, SubsonicSong, performCacheMaintenance(), AutoplayQueueItem, ScoredCandidate (+1 more)

### Community 55 - "offline-collections.test.tsx"
Cohesion: 0.17
Nodes (11): collection(), downloadedSong(), harness(), mockGetAlbum, mockGetPlaylist, mockPlaySong, NetworkState, NetworkTestContext (+3 more)

### Community 58 - "audio-cache-store.ts"
Cohesion: 0.13
Nodes (21): useAudioCache(), DEFAULT_CACHE_CONFIG, DEFAULT_NETWORK_STATE, DEFAULT_PREFETCH_CONFIG, initialState, StoreState, useAudioCacheStore, useCacheConfig() (+13 more)

### Community 59 - "custom-alert-api.ts"
Cohesion: 0.07
Nodes (41): AlertProvider(), AlertButton, AlertButtonStyle, AlertOptions, AlertPromptKeyboardType, AlertPromptType, AlertState, getSnapshot() (+33 more)

### Community 60 - "audio-cache-errors.ts"
Cohesion: 0.12
Nodes (12): AudioCacheProvider(), AudioCacheProviderProps, AudioFileInfo, CacheMetadata, CacheProgress, AudioCacheError, CACHE_RETRY_CONFIG, CacheHealthReport (+4 more)

### Community 61 - "sleep-timer-context.tsx"
Cohesion: 0.26
Nodes (10): createInactiveState(), SleepTimerContext, SleepTimerContextType, sleepTimerOptions, SleepTimerProvider(), SleepTimerState, SLEEP_TIMER_MINUTE_OPTIONS, SleepTimerMinuteOption (+2 more)

### Community 62 - "SubsonicError"
Cohesion: 0.22
Nodes (3): fetchJsonChecked(), SubsonicCommandResult, SubsonicError

### Community 64 - "Development"
Cohesion: 0.17
Nodes (11): Checks, Development, Getting started, Install dependencies, More ways to listen, Music in Sonder, Pixabay genre artwork (optional), Prerequisites (+3 more)

### Community 65 - "subsonic-playback-cleanup.test.tsx"
Cohesion: 0.21
Nodes (9): SubsonicContext, SubsonicContextType, SubsonicProvider(), clearQueue, Consumer(), credentialListeners, CredentialsListener, mount() (+1 more)

### Community 66 - "bitPerfectCelebration.test.tsx"
Cohesion: 0.23
Nodes (12): PlaybackAura(), BitPerfectLabel(), BitPerfectCelebrationProvider(), useBitPerfectCelebration(), Celebration, Consumer(), harness(), MissingProvider() (+4 more)

### Community 69 - "Dynamic workflows with `run_workflow`"
Cohesion: 0.20
Nodes (9): Agents that keep their context, Behavior to know, Calling tools from the script, Dynamic workflows with `run_workflow`, Example, Primitives, Reading earlier conversation steps, Script rules (+1 more)

### Community 70 - "prepare-audio.cjs"
Cohesion: 0.14
Nodes (9): adapter, cache, {createHash}, {execFileSync}, fs, hash, output, path (+1 more)

### Community 71 - "audio-player-login.test.tsx"
Cohesion: 0.15
Nodes (10): react-test-renderer, react-test-renderer, mockFlyout, mockPlayer, clearNativeQueue, Consumer(), setAudioEnhancement, setQueue (+2 more)

### Community 72 - "settings.test.tsx"
Cohesion: 0.22
Nodes (5): version, SettingsNavigator(), mockGoBack, mockNavigate, provideSubsonic()

### Community 73 - "bottom-aura.tsx"
Cohesion: 0.27
Nodes (9): @shopify/react-native-skia, AURA_PRESETS, AURA_SHADER, AuraPreset, safeNumber(), WEB_FRAGMENT_SHADER, BottomAura(), BottomAuraProps (+1 more)

### Community 75 - "r"
Cohesion: 0.15
Nodes (17): bc(), eb(), Eo(), fb(), ga(), ib(), mb(), pa() (+9 more)

### Community 76 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, android, ios, lint, start, test

### Community 77 - "flyout-menu.tsx"
Cohesion: 0.07
Nodes (38): radio-browser-api, react-native-svg, FlyoutAction, FlyoutContext, FlyoutContextValue, FlyoutOptions, FlyoutProvider(), StationCard() (+30 more)

### Community 78 - "metro.config.js"
Cohesion: 0.40
Nodes (3): config, { getDefaultConfig, mergeConfig }, @react-native/metro-config

### Community 79 - "tsconfig.json"
Cohesion: 0.40
Nodes (4): exclude, extends, include, @react-native/typescript-config

### Community 81 - "readCanvasCache"
Cohesion: 0.44
Nodes (10): cacheKey(), getAppleMusicCanvasByAlbumArtist(), getAppleMusicCanvasByAlbumId(), getAppleMusicCanvasBySongArtist(), readCanvasCache(), writeCanvasCache(), cacheKey(), getTidalCanvasByAlbumArtist() (+2 more)

### Community 82 - "album-card.tsx"
Cohesion: 0.24
Nodes (10): AlbumCard(), AlbumCardProps, ExtendedAlbum, RootStackParamList, ScreenComponentType, CuratedCollection, AlbumListScreen(), SetupOpenSubsonicScreen() (+2 more)

### Community 83 - "utils/local-media.ts"
Cohesion: 0.14
Nodes (15): localSongIdForUri(), albumIdFor(), artistIdFor(), getArtworkUri(), LOCAL_FILES_PLAYLIST_ID, LOCAL_FILES_PLAYLIST_NAME, LOCAL_MEDIA_ENABLED_KEY, LOCAL_MEDIA_LAST_SCAN_KEY (+7 more)

### Community 100 - "types/subsonic.ts"
Cohesion: 0.11
Nodes (19): LibraryContextType, DEFAULT_SUBSONIC_CONFIG, SubsonicAlbumList, SubsonicApiResponse, SubsonicArtistRef, SubsonicChannel, SubsonicChannels, SubsonicConfig (+11 more)

### Community 102 - "animated-image.test.ts"
Cohesion: 0.36
Nodes (7): gif(), gifFrameBlock(), le16(), le32(), png(), PNG_SIGNATURE, webp()

### Community 109 - "useCanvasArtwork.ts"
Cohesion: 0.38
Nodes (6): CanvasArtworkViewProps, KeyedCandidates, KeyedIndex, UseCanvasArtworkOptions, UseCanvasArtworkResult, CanvasArtwork

### Community 112 - "cast-handoff.test.ts"
Cohesion: 0.40
Nodes (4): loadMedia, mockEnd, mockEvents, session

### Community 118 - "Tween"
Cohesion: 0.27
Nodes (10): _assertThisInitialized(), hc(), ra(), Timeline(), Tween(), va(), w(), wa() (+2 more)

### Community 119 - "t"
Cohesion: 0.24
Nodes (10): Bb(), Cb(), Context(), db(), Fc(), gb(), Gc(), hb() (+2 more)

### Community 121 - "ja"
Cohesion: 0.28
Nodes (9): Aa(), Animation(), Ba(), ja(), la(), Sa(), Ta(), ub() (+1 more)

### Community 123 - "ae"
Cohesion: 0.36
Nodes (8): ae(), ce(), ia(), je(), ka(), ke(), pe(), Qd()

### Community 124 - "v"
Cohesion: 0.29
Nodes (7): ab(), ea(), fa(), le(), me(), ua(), v()

### Community 128 - "Sonder • the record that travels"
Cohesion: 0.50
Nodes (3): Caption, Sonder • the record that travels, Storyboard and music cue guidance

### Community 129 - "Mc"
Cohesion: 0.50
Nodes (4): ha(), Kc(), Mc(), Tb()

### Community 130 - "react-native-video.js"
Cohesion: 0.21
Nodes (5): React, Video, { View }, getGreeting(), GREETINGS

## Knowledge Gaps
- **36 isolated node(s):** `UIKit`, `React`, `React_RCTAppDelegate`, `React_RCTLinking`, `ReactAppDependencyProvider` (+31 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 763 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **48 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AppShell()` connect `App.tsx` to `react`, `changelog.test.tsx`, `spotify-auth.ts`, `screens/library.tsx`, `flyout-menu.tsx`, `CdmModule`, `getItem`, `useAppTheme`, `useBitPerfectAura.ts`?**
  _High betweenness centrality (0.241) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `getItem()` (e.g. with `subsonic-playback-cleanup.test.tsx` and `mount()`) actually correct?**
  _`getItem()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `UIKit`, `React`, `React_RCTAppDelegate` to the rest of the system?**
  _36 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `canvas/index.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.11742424242424243 - nodes in this community are weakly interconnected._
- **Why does `CdmModule` connect `CdmModule` to `SystemUiModule.kt`, `Callback`, `CdmPackage.kt`?**
  _High betweenness centrality (0.227) - this node is a cross-community bridge._
- **Should `react` be split into smaller, more focused modules?**
  _Cohesion score 0.06922090870246404 - nodes in this community are weakly interconnected._
- **Why does `react-native` connect `react` to `react-native-video.js`, `changelog.test.tsx`, `screens/library.tsx`, `useAppTheme`, `aurora-background.tsx`, `package.json`, `local-media-store.ts`, `getItem`, `useAppTheme`, `App.tsx`, `useBitPerfectAura.ts`, `scanner.ts`, `offline-downloads-store.ts`, `useBitPerfectAura.test.tsx`, `car-home.tsx`, `now_playing.tsx`, `audio-player-context.tsx`, `useScreenCornerRadius.test.tsx`, `custom-alert-api.ts`, `audio-cache-errors.ts`, `settings.test.tsx`, `bottom-aura.tsx`, `flyout-menu.tsx`, `album-card.tsx`, `types/subsonic.ts`?**
  _High betweenness centrality (0.147) - this node is a cross-community bridge._