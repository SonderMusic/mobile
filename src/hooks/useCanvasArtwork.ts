/**
 * Resolves and tracks Canvas artwork for the currently playing track.
 *
 * Ported behaviour from cosmictaserdev-creator/Convx (GPL-3.0): candidates are
 * fetched once per track/source, validated against the requested artist and
 * title/album, and the player advances to the next candidate when one fails to
 * render. Artwork that rendered once is remembered.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { markCanvasProven, resolveCanvasCandidates } from '../services/canvas';
import type { CanvasArtwork } from '../services/canvas/types';
import { useCanvasPreferences } from '../stores/canvas-store';

export interface UseCanvasArtworkOptions {
  title?: string | null;
  artist?: string | null;
  album?: string | null;
  /** Extra gate, e.g. only fetch while the player is mounted. */
  enabled?: boolean;
}

export interface UseCanvasArtworkResult {
  artwork: CanvasArtwork | null;
  /** True while the first lookup for this track is in flight. */
  isLoading: boolean;
  /** Moves to the next provider result after a playback error. */
  onError: () => void;
  /** Remembers the current result as playable. */
  onReady: () => void;
}

interface KeyedCandidates {
  key: string;
  candidates: CanvasArtwork[];
}

interface KeyedIndex {
  key: string;
  index: number;
}

export function useCanvasArtwork({
  title,
  artist,
  album,
  enabled = true,
}: UseCanvasArtworkOptions): UseCanvasArtworkResult {
  const canvasEnabled = useCanvasPreferences(state => state.enabled);
  const source = useCanvasPreferences(state => state.source);

  const request = useMemo(
    () => ({
      title: title?.trim() ?? '',
      artist: artist?.trim() ?? '',
      album: album?.trim() ?? '',
    }),
    [title, artist, album],
  );

  const shouldFetch =
    enabled &&
    canvasEnabled &&
    request.title.length > 0 &&
    request.artist.length > 0;

  const key = useMemo(
    () =>
      [
        request.title,
        request.artist,
        request.album,
        source,
        shouldFetch ? 'on' : 'off',
      ].join('|'),
    [request, source, shouldFetch],
  );

  const [loaded, setLoaded] = useState<KeyedCandidates>({
    key: '',
    candidates: [],
  });
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<KeyedIndex>({
    key: '',
    index: 0,
  });

  useEffect(() => {
    if (!shouldFetch) return;

    const controller = new AbortController();
    let cancelled = false;

    resolveCanvasCandidates({ ...request, source, signal: controller.signal })
      .then(result => {
        if (!cancelled) setLoaded({ key, candidates: result });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key, candidates: [] });
      })
      .finally(() => {
        if (!cancelled) setSettledKey(key);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [key, request, shouldFetch, source]);

  const candidates = loaded.key === key ? loaded.candidates : [];
  const candidateIndex = selected.key === key ? selected.index : 0;
  const artwork = candidates[candidateIndex] ?? null;
  const isLoading = shouldFetch && settledKey !== key;

  const onError = useCallback(() => {
    setSelected(previous => ({
      key,
      index: (previous.key === key ? previous.index : 0) + 1,
    }));
  }, [key]);

  const onReady = useCallback(() => {
    if (artwork) markCanvasProven(request, source, artwork);
  }, [artwork, request, source]);

  return { artwork, isLoading, onError, onReady };
}
