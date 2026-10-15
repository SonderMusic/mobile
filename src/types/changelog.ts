export type ChangelogItemType = 'Added' | 'Changed' | 'Fixed';

export interface ChangelogItem {
  type: ChangelogItemType;
  title: string;
  description: string;
  image?: string | null;
}

export interface ChangelogRelease {
  version: string;
  title: string;
  description?: string;
  date?: string;
  image?: string | null;
  items: ChangelogItem[];
}

export interface ChangelogData {
  releases: ChangelogRelease[];
}
