import type { NitroSQLiteConnection, QueryResultRow } from 'react-native-nitro-sqlite';
import type { LocalMediaFolder, LocalTrackRow } from '../../types/local-media';

/**
 * SQLite persistence for the local media index.
 *
 * Only metadata lives here – audio stays in the user's folders. Rows are
 * upserted during scans and keyed by the file URI so re-adding a folder does
 * not duplicate tracks.
 */

const DATABASE_NAME = 'local_media.sqlite';

let connection: NitroSQLiteConnection | null = null;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS local_media_folders (
    uri TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    added_at INTEGER NOT NULL,
    last_scanned_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS local_tracks (
    id TEXT PRIMARY KEY NOT NULL,
    uri TEXT NOT NULL UNIQUE,
    folder_uri TEXT NOT NULL,
    relative_path TEXT NOT NULL,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    album TEXT NOT NULL,
    album_artist TEXT NOT NULL,
    track INTEGER NOT NULL DEFAULT 0,
    disc INTEGER NOT NULL DEFAULT 0,
    year INTEGER NOT NULL DEFAULT 0,
    duration INTEGER NOT NULL DEFAULT 0,
    genre TEXT NOT NULL DEFAULT '',
    file_type TEXT NOT NULL DEFAULT '',
    bit_depth INTEGER NOT NULL DEFAULT 0,
    sample_rate INTEGER NOT NULL DEFAULT 0,
    bitrate INTEGER NOT NULL DEFAULT 0,
    artwork_uri TEXT,
    size INTEGER NOT NULL DEFAULT 0,
    modified_at INTEGER NOT NULL DEFAULT 0,
    added_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_local_tracks_folder ON local_tracks (folder_uri)`,
  `CREATE INDEX IF NOT EXISTS idx_local_tracks_album ON local_tracks (album_artist, album)`,
  `CREATE INDEX IF NOT EXISTS idx_local_tracks_title ON local_tracks (title)`,
];

function getConnection(): NitroSQLiteConnection {
  if (connection) return connection;

  // Required lazily: keeping the native module out of the import graph means
  // unit tests (and platforms without the module) can still load the app code.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { open } = require('react-native-nitro-sqlite') as {
    open: (options: { name: string }) => NitroSQLiteConnection;
  };

  const db = open({ name: DATABASE_NAME });
  db.execute('PRAGMA journal_mode = WAL');
  for (const statement of SCHEMA) {
    db.execute(statement);
  }
  migrateQualityColumns(db);
  connection = db;
  return db;
}

/**
 * Adds audio-quality columns to databases created before they existed.
 * `CREATE TABLE IF NOT EXISTS` does not alter an existing table, so check the
 * actual schema instead of relying on schema versioning.
 */
function migrateQualityColumns(db: NitroSQLiteConnection): void {
  const columns = new Set(
    db
      .execute('PRAGMA table_info(local_tracks)')
      .rows._array.map(row => toText(row.name)),
  );
  const additions: Array<[string, string]> = [
    ['file_type', "TEXT NOT NULL DEFAULT ''"],
    ['bit_depth', 'INTEGER NOT NULL DEFAULT 0'],
    ['sample_rate', 'INTEGER NOT NULL DEFAULT 0'],
    ['bitrate', 'INTEGER NOT NULL DEFAULT 0'],
  ];

  let addedColumn = false;
  for (const [name, definition] of additions) {
    if (!columns.has(name)) {
      db.execute(
        `ALTER TABLE local_tracks ADD COLUMN ${name} ${definition}`,
      );
      addedColumn = true;
    }
  }

  // Existing rows were indexed before quality metadata was available. Invalidate
  // their fingerprints so the next scan re-reads tags instead of keeping zeros.
  if (addedColumn) {
    db.execute('UPDATE local_tracks SET size = -1');
  }
}

function toNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toText(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function rowToFolder(row: QueryResultRow): LocalMediaFolder {
  return {
    uri: toText(row.uri),
    name: toText(row.name),
    addedAt: toNumber(row.added_at),
    lastScannedAt:
      row.last_scanned_at === null || row.last_scanned_at === undefined
        ? null
        : toNumber(row.last_scanned_at),
  };
}

function rowToTrack(row: QueryResultRow): LocalTrackRow {
  return {
    id: toText(row.id),
    uri: toText(row.uri),
    folderUri: toText(row.folder_uri),
    relativePath: toText(row.relative_path),
    title: toText(row.title),
    artist: toText(row.artist),
    album: toText(row.album),
    albumArtist: toText(row.album_artist),
    track: toNumber(row.track),
    disc: toNumber(row.disc),
    year: toNumber(row.year),
    duration: toNumber(row.duration),
    genre: toText(row.genre),
    fileType: toText(row.file_type),
    bitDepth: toNumber(row.bit_depth),
    sampleRate: toNumber(row.sample_rate),
    bitrate: toNumber(row.bitrate),
    artworkUri: row.artwork_uri === null || row.artwork_uri === undefined ? null : toText(row.artwork_uri),
    size: toNumber(row.size),
    modifiedAt: toNumber(row.modified_at),
    addedAt: toNumber(row.added_at),
    lastSeenAt: toNumber(row.last_seen_at),
  };
}

export async function getFolders(): Promise<LocalMediaFolder[]> {
  const result = await getConnection().executeAsync<QueryResultRow>(
    'SELECT uri, name, added_at, last_scanned_at FROM local_media_folders ORDER BY added_at ASC',
  );
  return result.rows._array.map(rowToFolder);
}

export async function upsertFolder(folder: LocalMediaFolder): Promise<void> {
  await getConnection().executeAsync(
    `INSERT INTO local_media_folders (uri, name, added_at, last_scanned_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(uri) DO UPDATE SET name = excluded.name, last_scanned_at = excluded.last_scanned_at`,
    [folder.uri, folder.name, folder.addedAt, folder.lastScannedAt],
  );
}

export async function removeFolder(folderUri: string): Promise<void> {
  const db = getConnection();
  await db.executeAsync('DELETE FROM local_tracks WHERE folder_uri = ?', [folderUri]);
  await db.executeAsync('DELETE FROM local_media_folders WHERE uri = ?', [folderUri]);
}

export async function setFolderScanned(folderUri: string, scannedAt: number): Promise<void> {
  await getConnection().executeAsync(
    'UPDATE local_media_folders SET last_scanned_at = ? WHERE uri = ?',
    [scannedAt, folderUri],
  );
}

export async function getTracks(): Promise<LocalTrackRow[]> {
  const result = await getConnection().executeAsync<QueryResultRow>(
    `SELECT * FROM local_tracks
     ORDER BY album_artist COLLATE NOCASE, album COLLATE NOCASE, disc, track, title COLLATE NOCASE`,
  );
  return result.rows._array.map(rowToTrack);
}

export interface TrackFingerprint {
  size: number;
  modifiedAt: number;
}

export async function getTrackFingerprints(
  folderUri: string,
): Promise<Map<string, TrackFingerprint>> {
  const result = await getConnection().executeAsync<QueryResultRow>(
    'SELECT uri, size, modified_at FROM local_tracks WHERE folder_uri = ?',
    [folderUri],
  );
  const fingerprints = new Map<string, TrackFingerprint>();
  result.rows._array.forEach(row => {
    fingerprints.set(toText(row.uri), {
      size: toNumber(row.size),
      modifiedAt: toNumber(row.modified_at),
    });
  });
  return fingerprints;
}

export async function upsertTrack(track: LocalTrackRow): Promise<void> {
  await getConnection().executeAsync(
    `INSERT INTO local_tracks (
      id, uri, folder_uri, relative_path, title, artist, album, album_artist,
      track, disc, year, duration, genre, file_type, bit_depth, sample_rate,
      bitrate, artwork_uri, size, modified_at, added_at, last_seen_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      uri = excluded.uri,
      folder_uri = excluded.folder_uri,
      relative_path = excluded.relative_path,
      title = excluded.title,
      artist = excluded.artist,
      album = excluded.album,
      album_artist = excluded.album_artist,
      track = excluded.track,
      disc = excluded.disc,
      year = excluded.year,
      duration = excluded.duration,
      genre = excluded.genre,
      file_type = excluded.file_type,
      bit_depth = excluded.bit_depth,
      sample_rate = excluded.sample_rate,
      bitrate = excluded.bitrate,
      artwork_uri = excluded.artwork_uri,
      size = excluded.size,
      modified_at = excluded.modified_at,
      last_seen_at = excluded.last_seen_at`,
    [
      track.id,
      track.uri,
      track.folderUri,
      track.relativePath,
      track.title,
      track.artist,
      track.album,
      track.albumArtist,
      track.track,
      track.disc,
      track.year,
      track.duration,
      track.genre,
      track.fileType,
      track.bitDepth,
      track.sampleRate,
      track.bitrate,
      track.artworkUri,
      track.size,
      track.modifiedAt,
      track.addedAt,
      track.lastSeenAt,
    ],
  );
}

export async function markTrackSeen(trackId: string, seenAt: number): Promise<void> {
  await getConnection().executeAsync(
    'UPDATE local_tracks SET last_seen_at = ? WHERE id = ?',
    [seenAt, trackId],
  );
}

export async function deleteMissingTracks(
  folderUri: string,
  scanStartedAt: number,
): Promise<number> {
  const result = await getConnection().executeAsync(
    'DELETE FROM local_tracks WHERE folder_uri = ? AND last_seen_at < ?',
    [folderUri, scanStartedAt],
  );
  return toNumber(result.rowsAffected);
}

export async function countTracks(): Promise<number> {
  const result = await getConnection().executeAsync<QueryResultRow>(
    'SELECT COUNT(*) AS count FROM local_tracks',
  );
  return toNumber(result.rows._array[0]?.count);
}

/** Used by the setup/settings "forget everything" path. */
export async function clearLocalMediaDatabase(): Promise<void> {
  const db = getConnection();
  await db.executeAsync('DELETE FROM local_tracks');
  await db.executeAsync('DELETE FROM local_media_folders');
}
