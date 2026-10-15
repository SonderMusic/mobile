import defaultChangelog from '../../assets/changelog.json';
import type { ChangelogData, ChangelogRelease } from '../types/changelog';
import { CURRENT_APP_VERSION } from './storage';

/**
 * Loads the changelog data either from a remote JSON file URL or from the local bundled json.
 */
export async function loadChangelog(sourceJsonUrl?: string): Promise<ChangelogData> {
  if (sourceJsonUrl) {
    try {
      const response = await fetch(sourceJsonUrl);
      if (response.ok) {
        const json = await response.json();
        if (json && Array.isArray(json.releases)) {
          return json as ChangelogData;
        }
      }
    } catch (error) {
      console.warn('[Changelog] Failed to load remote changelog, falling back to bundled JSON:', error);
    }
  }

  return defaultChangelog as ChangelogData;
}

/**
 * Retrieves the specific release entry for a version, or the most recent release.
 */
export function getReleaseForVersion(
  data: ChangelogData,
  version: string = CURRENT_APP_VERSION,
): ChangelogRelease | null {
  if (!data?.releases?.length) return null;
  return data.releases.find(r => r.version === version) ?? data.releases[0];
}
