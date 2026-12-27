/**
 * Resolves whether a station favicon is animated, so the player can show it the
 * way album Canvas artwork is shown.
 *
 * The probe answers asynchronously, so the favicon starts life as a normal
 * still image and only becomes a Canvas once animation is confirmed.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  detectAnimatedFavicon,
  readCachedFaviconAnimation,
  rememberFaviconAnimation,
} from '../services/favicon-animation';
import type { AnimatedImageFormat } from '../utils/animated-image';

export interface UseAnimatedFaviconResult {
  /** The favicon URL when it is animated, otherwise null. */
  url: string | null;
  format: AnimatedImageFormat | null;
  /** Call when the animated image fails to load so it falls back to a still. */
  onError: () => void;
}

interface ProbeResult {
  url: string;
  format: AnimatedImageFormat | null;
}

export function useAnimatedFavicon(
  url: string | null,
  enabled = true,
): UseAnimatedFaviconResult {
  const shouldProbe = enabled && !!url && /^https?:\/\//i.test(url);

  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!shouldProbe || !url) return;

    const cached = readCachedFaviconAnimation(url);
    if (cached !== undefined) {
      setProbe({ url, format: cached });
      return;
    }

    const controller = new AbortController();
    detectAnimatedFavicon(url, controller.signal)
      .then(format => {
        if (!controller.signal.aborted) setProbe({ url, format });
      })
      .catch(() => {
        // Treated as still; the next play of this station probes again.
      });

    return () => controller.abort();
  }, [shouldProbe, url]);

  const onError = useCallback(() => {
    if (!url) return;
    rememberFaviconAnimation(url, null);
    setFailedUrl(url);
  }, [url]);

  const resolved = probe && probe.url === url ? probe : null;
  const isUsable = enabled && resolved?.format != null && failedUrl !== url;

  return {
    url: isUsable ? url : null,
    format: isUsable ? resolved?.format ?? null : null,
    onError,
  };
}
