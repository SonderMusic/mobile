import {
  buildPixabaySearchUrl,
  getCachedGenreImage,
  getKnownGenreImage,
  isAiGeneratedPixabayPhoto,
  normalizeGenre,
} from '../src/services/pixabay-service';

describe('pixabay service', () => {
  it('normalizes genre cache keys', () => {
    expect(normalizeGenre('  Synth   Pop  ')).toBe('synth pop');
  });

  it('builds a landscape, photo-only music search URL', () => {
    const url = buildPixabaySearchUrl('Hip Hop', 'test-key');

    expect(url).toContain('https://pixabay.com/api/?');
    expect(url).toContain('key=test-key');
    expect(url).toContain('q=Hip%20Hop%20music');
    expect(url).toContain('image_type=photo');
    expect(url).toContain('orientation=horizontal');
    expect(url).toContain('safesearch=true');
    expect(url).toContain('per_page=20');
  });

  it('returns fixed artwork for known genres without an API request', () => {
    const image = getKnownGenreImage('Rock');

    expect(image).not.toBeNull();
    expect(image?.url).toContain('cdn.pixabay.com');
    expect(image?.photoUrl).toContain('pixabay.com/photos/');
  });

  it('covers the extended genre dictionary', () => {
    [
      'African Music',
      'Asian Music',
      'Latin',
      'Math Rock',
      'Vocaloid',
      'Films',
      'Games',
    ].forEach(genre => {
      expect(getKnownGenreImage(genre)).not.toBeNull();
    });
  });

  it('matches genre aliases', () => {
    expect(getKnownGenreImage('hip-hop')).toEqual(
      getKnownGenreImage('Hip Hop'),
    );
    expect(getKnownGenreImage('drum & bass')).toEqual(
      getKnownGenreImage('Drum and Bass'),
    );
    expect(getKnownGenreImage('edm')).toEqual(getKnownGenreImage('Electronic'));
    expect(getKnownGenreImage('electro')).toEqual(
      getKnownGenreImage('Electronic'),
    );
    expect(getKnownGenreImage('film score')).toEqual(
      getKnownGenreImage('Films'),
    );
    expect(getKnownGenreImage('video game music')).toEqual(
      getKnownGenreImage('Games'),
    );
  });

  it('returns null for unknown or blank genres', () => {
    expect(getKnownGenreImage('   ')).toBeNull();
    expect(getKnownGenreImage('Definitely Not A Known Genre')).toBeNull();
    expect(getCachedGenreImage('   ')).toBeNull();
    expect(getCachedGenreImage('Definitely Not A Cached Genre')).toBeNull();
  });

  it('detects AI-generated results from tags and page URLs', () => {
    expect(
      isAiGeneratedPixabayPhoto({
        tags: 'music, ai-generated, neon',
        pageURL: 'https://pixabay.com/photos/example-1/',
      }),
    ).toBe(true);
    expect(
      isAiGeneratedPixabayPhoto({
        tags: 'music, concert, guitar',
        pageURL: 'https://pixabay.com/photos/example-2/',
      }),
    ).toBe(false);
  });
});
