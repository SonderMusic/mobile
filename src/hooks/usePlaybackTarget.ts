import { useEffect, useMemo, useState } from 'react';
import { useAudioPlayer } from '../contexts/audio-player-context';
import {
  currentTrack,
  RemoteTrack,
  sendRemote,
  useRemote,
} from '../stores/sonder-remote';
import { useOfflineDownloadStore } from '../stores/offline-downloads-store';
import { toLocalImageUri } from '../utils/offline-paths';
import { getLocalArtworkUri } from '../utils/local-media';
import { lookupArtwork, AlbumArtResult } from '../utils/lyrics';
import subsonicService from '../utils/subsonic';

export function useRemoteArtwork(track?: RemoteTrack | null) {
  const artist = track?.artist;
  const name = track?.name;
  const [cover, setCover] = useState<{
    artist: string;
    name: string;
    art: AlbumArtResult;
  }>();
  useEffect(() => {
    if (!artist || !name) return;
    let active = true;
    lookupArtwork(artist, name).then(art => {
      if (active) setCover({ artist, name, art });
    });
    return () => {
      active = false;
    };
  }, [artist, name]);
  return cover && cover.artist === artist && cover.name === name
    ? cover.art
    : null;
}

export function usePlaybackTarget() {
  const local = useAudioPlayer();
  const remote = useRemote(s => s.session);
  const remoteTrack = remote && currentTrack(remote.state);
  const art = useRemoteArtwork(remoteTrack);
  const currentSong = remote ? null : local.currentSong;
  const currentStation = remote ? null : local.currentStation;
  const currentStationSong = remote ? null : local.currentStationSong;
  const onDesktop = Boolean(remote);
  const coverUrl = useMemo(() => {
    if (onDesktop) return art?.imageUrl ?? null;
    if (currentSong) {
      const localCover = getLocalArtworkUri(currentSong);
      if (localCover) return localCover;
      const offline = useOfflineDownloadStore.getState().songs[currentSong.id];
      if (offline?.status === 'completed' && offline.artworkPath)
        return toLocalImageUri(offline.artworkPath);
      return subsonicService.getCoverArtUrl(
        currentSong.coverArt || currentSong.id,
      );
    }
    return (
      currentStationSong?.albumArt.imageUrl || currentStation?.favicon || null
    );
  }, [onDesktop, art, currentSong, currentStationSong, currentStation]);
  return {
    local,
    remote,
    remoteTrack,
    coverUrl,
    currentSong,
    currentStation,
    currentStationSong,
    canControl: !remote || (!remote.desktop.guest && !remote.state.casting),
    isPlaying: remote
      ? Boolean(remoteTrack && !remote.state.paused)
      : local.isPlaying,
    currentTime: remote ? remote.state.position_ms / 1000 : local.currentTime,
    pause: remote ? () => sendRemote('pause') : local.pause,
    resume: remote ? () => sendRemote('play') : local.resume,
    playNext: remote ? () => sendRemote('next') : local.playNext,
    playPrevious: remote ? () => sendRemote('previous') : local.playPrevious,
  };
}
