import { useEffect, useState } from 'react';
import {
  fetchGenreImage,
  getCachedGenreImage,
  getKnownGenreImage,
  hasPixabayApiKey,
  type GenreImage,
} from '../services/pixabay-service';

const FETCH_CONCURRENCY = 3;
const MAX_FETCHES_PER_SESSION = 40;

function getLocalGenreImage(genre: string): GenreImage | null {
  return getKnownGenreImage(genre) ?? getCachedGenreImage(genre);
}

/**
 * Loads Pixabay artwork for each genre. Common genres use a bundled image
 * dictionary, while other genres are looked up through the search API in small
 * batches to stay within the rate limit.
 */
export function useGenreImages(genres: string[]) {
  const [images, setImages] = useState<Record<string, GenreImage>>(() => {
    const initial: Record<string, GenreImage> = {};
    genres.forEach(genre => {
      const image = getLocalGenreImage(genre);
      if (image) initial[genre] = image;
    });
    return initial;
  });

  useEffect(() => {
    if (genres.length === 0) return;

    let cancelled = false;
    const localImages: Record<string, GenreImage> = {};

    genres.forEach(genre => {
      const image = getLocalGenreImage(genre);
      if (image) localImages[genre] = image;
    });

    if (Object.keys(localImages).length > 0) {
      setImages(previous => {
        const next = { ...previous };
        let changed = false;

        Object.entries(localImages).forEach(([genre, image]) => {
          if (!next[genre]) {
            next[genre] = image;
            changed = true;
          }
        });

        return changed ? next : previous;
      });
    }

    if (!hasPixabayApiKey) return;

    const queue = genres
      .filter(genre => !localImages[genre])
      .slice(0, MAX_FETCHES_PER_SESSION);
    if (queue.length === 0) return;

    let nextIndex = 0;

    const worker = async () => {
      while (!cancelled) {
        const genre = queue[nextIndex];
        nextIndex += 1;
        if (!genre) return;

        const image = await fetchGenreImage(genre);
        if (!image || cancelled) continue;

        setImages(previous =>
          previous[genre] ? previous : { ...previous, [genre]: image },
        );
      }
    };

    const workers = Array.from(
      { length: Math.min(FETCH_CONCURRENCY, queue.length) },
      worker,
    );

    Promise.all(workers).catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [genres]);

  return images;
}
