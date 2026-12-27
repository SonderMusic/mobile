import { getItem, STORES } from './storage';

export type PickedFile = {
  uri: string;
  name: string;
  type: string;
  size?: number | null;
};

export type FolderMode = 'pattern' | 'fixed';

export type UploadOneOptions = {
  folderMode: FolderMode;
  /** Required when folderMode is 'pattern'. */
  folderPattern?: string;
  /** Required when folderMode is 'fixed'. */
  subdir?: string;
};

export type UploadedFileResult = {
  originalName: string;
  storedAs: string;
};

export type UploadResponse = {
  message?: string;
  error?: string;
  files?: UploadedFileResult[];
};

/**
 * Upload a single file to the naviload server.
 *
 * Mirrors the web client's upload mechanism: one file per request, folder
 * resolution delegated to the server via headers.
 */
export async function uploadOneFile(
  file: PickedFile,
  options: UploadOneOptions,
): Promise<UploadResponse> {
  const password = getItem<string>(STORES.NAVILOAD_CREDENTIALS, 'password');
  const url = getItem<string>(STORES.NAVILOAD_CREDENTIALS, 'url');

  if (!password || !url) {
    throw new Error('Naviload credentials not set.');
  }

  const headers: Record<string, string> = {
    'x-upload-password': password,
    'x-upload-folder-mode': options.folderMode,
  };

  if (options.folderMode === 'pattern') {
    if (options.folderPattern) {
      headers['x-upload-folder-pattern'] = options.folderPattern;
    }
  } else {
    if (options.subdir) {
      headers['x-upload-subdir'] = options.subdir;
    }
  }

  const form = new FormData();
  form.append('file', {
    uri: file.uri,
    name: file.name,
    type: file.type,
  } as any);

  const trimmed = url.endsWith('/') ? url.slice(0, -1) : url;

  const res = await fetch(trimmed + '/upload', {
    method: 'POST',
    headers,
    body: form,
  });

  const payload: UploadResponse = await res
    .json()
    .catch(() => ({} as UploadResponse));

  if (!res.ok) {
    if (res.status === 429) {
      throw new Error(
        'Rate limited — too many upload attempts. Try again shortly.',
      );
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error('Incorrect upload password.');
    }
    throw new Error(payload.error ?? `Upload failed (${res.status}).`);
  }

  return payload;
}

// ── Legacy batch helper (kept for backwards-compat if needed) ───────────

export type UploadOptions = {
  subdir: string;
};

export type BatchUploadResponse = {
  message: string;
  files: UploadedFileResult[];
};

export async function uploadFiles(
  files: PickedFile[],
  subdir: string,
): Promise<BatchUploadResponse> {
  const password = getItem<string>(STORES.NAVILOAD_CREDENTIALS, 'password');
  const url = getItem<string>(STORES.NAVILOAD_CREDENTIALS, 'url');

  if (!password || !url) {
    throw new Error('Naviload credentials not set.');
  }
  const form = new FormData();
  files.forEach(file => {
    form.append('files', {
      uri: file.uri,
      name: file.name,
      type: file.type,
    } as any);
  });

  const trimmed = url.endsWith('/') ? url.slice(0, -1) : url;

  const res = await fetch(trimmed + '/upload', {
    method: 'POST',
    headers: {
      'x-upload-password': password,
      'x-upload-subdir': subdir,
    },
    body: form,
  });

  if (res.status === 400) {
    const body = await res
      .json()
      .catch(() => ({ error: 'No files uploaded.' }));
    throw new Error(body.error ?? 'No files uploaded.');
  }

  if (res.status === 429) {
    throw new Error(
      'Rate limited — too many upload attempts. Try again shortly.',
    );
  }

  if (res.status === 401 || res.status === 403) {
    throw new Error('Incorrect upload password.');
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`${res.status} ${res.statusText} ${text}`);
  }

  return res.json();
}
