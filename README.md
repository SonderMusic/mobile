# Sonder

**Your music, from your server and your device.**

Sonder is a mobile music player built around streaming from OpenSubsonic-compatible servers and playing music stored on your device. Connect a server to browse and stream your personal collection, add local folders for music already on your phone, or use both libraries together. Internet radio is available as an additional way to listen.

## Music in Sonder

- **OpenSubsonic streaming:** Connect to an OpenSubsonic or compatible Subsonic server to browse albums, artists, genres, and songs; search your collection; and manage playlists and starred tracks. Sonder recognises Navidrome and other supported servers.
- **Server-aware quality selection:** Discover the transcoding formats your server supports and choose Original, CD-quality Lossless when available, or a discovered Low profile with a selectable bitrate. Data Saver can switch streaming to Low on cellular or other metered connections while preserving your usual quality choice for unmetered connections. Original playback remains available when transcoding is unsupported.
- **Music stored on your device:** Choose folders for Sonder to scan and keep indexed in a Local Files library. Play those tracks directly from your device without streaming them from a server.
- **Offline downloads:** Save music from your connected server in Sonder’s private storage for offline listening. These downloads are separate from the music folders in your Local Files library and can be removed to free space.
- **Playback controls:** Manage the queue, play next, shuffle, repeat, and set a sleep timer. Autoplay can extend the queue with similar songs.

## More ways to listen

- **Internet radio:** Discover and search stations through [Radio Browser](https://www.radio-browser.info/), save favourites, revisit listening history, and organise stations into curated collections. Radio does not require a music server.
- **Car view:** Use a simplified in-app interface with larger playback controls and configurable shortcuts to music and stations. This is not an Android Auto or CarPlay integration.
- **Spotify library transfer:** Authorise Spotify to read playlists, liked songs, saved albums, and followed artists, then review matches against music in your Subsonic library. This matches existing music; it does not download audio from Spotify or provide Spotify playback.
- **Appearance and storage:** Customise the app’s appearance, inspect local storage usage, and clear cached files.
- **Android audio options:** Request exclusive access to a USB DAC and enable best-effort sample-rate and bit-depth matching. Availability depends on the device, DAC, and playback path; bit-perfect output is not guaranteed.

## Getting started

1. Complete the welcome flow.
2. Connect your OpenSubsonic or compatible Subsonic server to stream your collection. You can also choose folders on your device to build a Local Files library; either source can be used on its own.
3. Browse and search from **Home** and **Library**, or use **Search** to find a track, album, artist, or station.
4. Open **Now Playing** for playback controls. Visit **Settings → Playback** to choose streaming quality and configure Data Saver.

Streaming from a server and listening to internet radio require a network connection. Local Files playback and downloaded tracks are available offline.

## Development

Sonder Mobile uses TypeScript, React 19, and React Native 0.87, with React Navigation, MMKV-backed local storage, and native audio playback integrations. The repository contains Android and iOS projects; Android-specific audio features are not available on iOS.

### Prerequisites

- Node.js **22.11.0 or newer**.
- pnpm and Git. The pnpm configuration patches `react-native-track-player` and `@dablulite/rn-audio-stream`.
- A working [React Native development environment](https://reactnative.dev/docs/set-up-your-environment).
- Android Studio and the Android SDK for Android development.
- macOS, Xcode, Ruby/Bundler, and CocoaPods for iOS development.

### Install dependencies

From the repository root:

```sh
pnpm install
```

The first Android build or iOS pod install needs GitHub access. Both run `scripts/prepare-audio.cjs` to prepare a pinned KotlinAudio or SwiftAudioEx dependency with the native audio enhancer. Generated sources are cached by content under `node_modules/.cache/sonder-audio`. No sibling checkout is required. After changing the player patch, reinstall with pnpm, run pod install on iOS and rebuild the native app.

**Settings → Playback → Lossy Audio Enhancer** is off by default. Adaptive mode adjusts processing to the stream. Subtle, Balanced and Strong set fixed strengths. Bit-Perfect Playback takes priority. Cast receivers and streams with lossless or unidentified codecs bypass the effect. The iOS adapter is experimental.

For iOS, install the Ruby dependencies from the repository root, then install pods from `ios/`:

```sh
bundle install
cd ios
bundle exec pod install
cd ..
```

### Run the app

Start Metro:

```sh
pnpm start
```

In a separate terminal, build and launch the app:

```sh
# Android emulator or connected device
pnpm android

# iOS simulator or connected device (macOS only)
pnpm ios
```

### Pixabay genre artwork (optional)

Genre cards use a bundled dictionary for common genres and Pixabay search for other genres. Copy `.env.example` to `.env` and add a free API key from the [Pixabay API docs](https://pixabay.com/api/docs/):

```sh
cp .env.example .env
# then set PIXABAY_API_KEY in .env
```

Restart Metro with a cleared cache after changing `.env`:

```sh
pnpm start --reset-cache
```

The search query appends `music`, requests landscape photos only, and filters AI-generated results before caching. Common genres work without a key. Without a key, or when a request fails, unknown genres use deterministic fallback colors. For release builds, add `PIXABAY_API_KEY` as a repository secret; the Android release workflow writes it into `.env` before bundling. Because this is a client-side key, it is present in the compiled app bundle.

### Checks

```sh
pnpm lint
pnpm test
```

### Project layout

- `src/screens/` — browsing, playback, onboarding, car view, and settings screens.
- `src/components/` — shared UI and navigation components.
- `src/contexts/` — playback, library, playlists, favourites, history, theme, and other shared state.
- `src/services/` — Subsonic access, local-media scanning, Spotify authorisation and transfer matching, and storage/cache services.
- `src/utils/` — shared helpers and native audio bridges.
- `android/` and `ios/` — native platform projects.
