import { readFileBase64 } from './fs';

/**
 * Lightweight, dependency-free audio tag reader.
 *
 * Local library scanning needs title/artist/album/duration without downloading
 * or copying the file. We therefore read only the small ranges we need for the
 * common container formats (MP3/ID3, FLAC, MP4/M4A, Ogg/Opus, WAV). Parsing is
 * best-effort: a damaged or unsupported file still yields a playable track
 * with filename-derived metadata.
 */

export interface ExtractedArtwork {
  mime: string;
  data: Uint8Array;
}

export interface AudioMetadata {
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  track?: number;
  disc?: number;
  year?: number;
  genre?: string;
  /** Seconds. */
  duration?: number;
  /** Bits per sample for lossless audio; omitted/0 for lossy codecs. */
  bitDepth?: number;
  /** Sample rate in Hz. */
  sampleRate?: number;
  /** Average bitrate in kbps. */
  bitrate?: number;
  artwork?: ExtractedArtwork;
}

export interface TrackMetadata extends AudioMetadata {
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  track: number;
  disc: number;
  year: number;
  genre: string;
  duration: number;
  /** Container extension, e.g. MP3, FLAC, WAV. */
  fileType: string;
  bitDepth: number;
  sampleRate: number;
  bitrate: number;
}

const MAX_TAG_BYTES = 2 * 1024 * 1024;
const MAX_ARTWORK_BYTES = 3 * 1024 * 1024;
const MAX_PREFIX_BYTES = 512 * 1024;
const MAX_TAIL_BYTES = 128 * 1024;

// ─── Byte helpers ────────────────────────────────────────────────────────────

function decodeBase64(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, '');
  const atobFn = (globalThis as { atob?: (value: string) => string }).atob;
  if (atobFn) {
    const binary = atobFn(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const output = new Uint8Array(Math.floor((cleaned.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const char = cleaned[i];
    if (char === '=') break;
    const value = alphabet.indexOf(char);
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output[index++] = (buffer >> bits) & 0xff;
    }
  }
  return output.slice(0, index);
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let value = '';
  const end = Math.min(bytes.length, offset + length);
  for (let i = offset; i < end; i++) {
    value += String.fromCharCode(bytes[i]);
  }
  return value;
}

function u16be(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function u16le(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function u24be(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) << 16) |
    ((bytes[offset + 1] ?? 0) << 8) |
    (bytes[offset + 2] ?? 0)
  );
}

function u32be(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) * 0x1000000 +
      ((bytes[offset + 1] ?? 0) << 16) +
      ((bytes[offset + 2] ?? 0) << 8) +
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function u32le(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) +
      ((bytes[offset + 1] ?? 0) << 8) +
      ((bytes[offset + 2] ?? 0) << 16) +
      (bytes[offset + 3] ?? 0) * 0x1000000) >>>
    0
  );
}

function u64be(bytes: Uint8Array, offset: number): number {
  return u32be(bytes, offset) * 0x100000000 + u32be(bytes, offset + 4);
}

function syncSafe(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) & 0x7f) << 21) |
    (((bytes[offset + 1] ?? 0) & 0x7f) << 14) |
    (((bytes[offset + 2] ?? 0) & 0x7f) << 7) |
    ((bytes[offset + 3] ?? 0) & 0x7f)
  );
}

function decodeLatin1(bytes: Uint8Array): string {
  let value = '';
  for (let i = 0; i < bytes.length; i++) {
    value += String.fromCharCode(bytes[i]);
  }
  return value.replace(/\0+$/g, '');
}

function decodeUtf8(bytes: Uint8Array): string {
  let value = '';
  let i = 0;
  while (i < bytes.length) {
    const first = bytes[i++];
    if (first === 0) break;
    if (first < 0x80) {
      value += String.fromCharCode(first);
      continue;
    }
    if (first < 0xe0) {
      value += String.fromCharCode(((first & 0x1f) << 6) | (bytes[i++] & 0x3f));
      continue;
    }
    if (first < 0xf0) {
      value += String.fromCharCode(
        ((first & 0x0f) << 12) |
          ((bytes[i++] & 0x3f) << 6) |
          (bytes[i++] & 0x3f),
      );
      continue;
    }
    const codePoint =
      ((first & 0x07) << 18) |
      ((bytes[i++] & 0x3f) << 12) |
      ((bytes[i++] & 0x3f) << 6) |
      (bytes[i++] & 0x3f);
    const adjusted = codePoint - 0x10000;
    value += String.fromCharCode(0xd800 + (adjusted >> 10), 0xdc00 + (adjusted & 0x3ff));
  }
  return value.replace(/\0+$/g, '');
}

function decodeUtf16(bytes: Uint8Array, littleEndian: boolean): string {
  let value = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const code = littleEndian ? u16le(bytes, i) : u16be(bytes, i);
    if (code === 0) break;
    value += String.fromCharCode(code);
  }
  return value;
}

function decodeEncodedText(bytes: Uint8Array, encoding: number): string {
  switch (encoding) {
    case 0:
      return decodeLatin1(bytes);
    case 1:
      if (bytes[0] === 0xff && bytes[1] === 0xfe) {
        return decodeUtf16(bytes.subarray(2), true);
      }
      if (bytes[0] === 0xfe && bytes[1] === 0xff) {
        return decodeUtf16(bytes.subarray(2), false);
      }
      return decodeUtf16(bytes, false);
    case 2:
      return decodeUtf16(bytes, false);
    default:
      return decodeUtf8(bytes);
  }
}

function readCString(bytes: Uint8Array, offset: number, encoding: number): { value: string; next: number } {
  if (encoding === 1 || encoding === 2) {
    let end = offset;
    while (end + 1 < bytes.length && !(bytes[end] === 0 && bytes[end + 1] === 0)) {
      end += 2;
    }
    return { value: decodeEncodedText(bytes.subarray(offset, end), encoding), next: end + 2 };
  }
  let end = offset;
  while (end < bytes.length && bytes[end] !== 0) end++;
  return { value: decodeEncodedText(bytes.subarray(offset, end), encoding), next: end + 1 };
}

function parseNumber(value: string | undefined): number {
  if (!value) return 0;
  const match = value.match(/\d+/);
  return match ? Number.parseInt(match[0], 10) : 0;
}

function parseYear(value: string | undefined): number {
  if (!value) return 0;
  const match = value.match(/\d{4}/);
  return match ? Number.parseInt(match[0], 10) : 0;
}

// ─── Range reader ────────────────────────────────────────────────────────────

class RangeReader {
  readonly size: number;
  private readonly uri: string;

  constructor(uri: string, size: number) {
    this.uri = uri;
    this.size = size > 0 ? size : Number.MAX_SAFE_INTEGER;
  }

  async read(offset: number, length: number): Promise<Uint8Array> {
    if (offset < 0 || length <= 0 || (this.size !== Number.MAX_SAFE_INTEGER && offset >= this.size)) {
      return new Uint8Array(0);
    }
    const clamped =
      this.size === Number.MAX_SAFE_INTEGER
        ? length
        : Math.min(length, Math.max(0, this.size - offset));
    if (clamped <= 0) return new Uint8Array(0);
    return decodeBase64(await readFileBase64(this.uri, offset, clamped));
  }

  async readString(offset: number, length: number): Promise<string> {
    return ascii(await this.read(offset, length), 0, length);
  }
}

// ─── MP3 / ID3 ───────────────────────────────────────────────────────────────

const MP3_BITRATES: Record<number, number[]> = {
  // key = version key (1, 2, 3 for MPEG 1, 2, 2.5) << 4 | layer
  0x11: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  0x12: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  0x13: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  0x21: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  0x22: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  0x23: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  0x31: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  0x32: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  0x33: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};

const MP3_SAMPLE_RATES: Record<number, number[]> = {
  1: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  3: [11025, 12000, 8000],
};

interface Mp3Frame {
  offset: number;
  bitrate: number;
  sampleRate: number;
  frameLength: number;
  samplesPerFrame: number;
  version: number;
  layer: number;
  channelMode: number;
}

function parseMp3FrameHeader(bytes: Uint8Array, offset: number): Mp3Frame | null {
  if (offset + 4 > bytes.length) return null;
  if (bytes[offset] !== 0xff || (bytes[offset + 1] & 0xe0) !== 0xe0) return null;

  const versionBits = (bytes[offset + 1] >> 3) & 0x03;
  const layerBits = (bytes[offset + 1] >> 1) & 0x03;
  const version = versionBits === 3 ? 1 : versionBits === 2 ? 2 : versionBits === 0 ? 3 : 0;
  const layer = layerBits === 3 ? 1 : layerBits === 2 ? 2 : layerBits === 1 ? 3 : 0;
  if (!version || !layer) return null;

  const bitrateIndex = (bytes[offset + 2] >> 4) & 0x0f;
  const sampleRateIndex = (bytes[offset + 2] >> 2) & 0x03;
  if (bitrateIndex === 0 || bitrateIndex === 15 || sampleRateIndex === 3) return null;

  const bitrateTable = MP3_BITRATES[(version << 4) | layer];
  const sampleRateTable = MP3_SAMPLE_RATES[version];
  if (!bitrateTable || !sampleRateTable) return null;

  const bitrate = bitrateTable[bitrateIndex] ?? 0;
  const sampleRate = sampleRateTable[sampleRateIndex] ?? 0;
  if (!bitrate || !sampleRate) return null;

  const padding = (bytes[offset + 2] >> 1) & 0x01;
  const channelMode = (bytes[offset + 3] >> 6) & 0x03;
  const samplesPerFrame =
    layer === 1 ? 384 : layer === 2 ? 1152 : version === 1 ? 1152 : 576;

  let frameLength: number;
  if (layer === 1) {
    frameLength = Math.floor((12 * bitrate * 1000) / sampleRate + padding) * 4;
  } else if (layer === 2) {
    frameLength = Math.floor((144 * bitrate * 1000) / sampleRate) + padding;
  } else {
    const coefficient = version === 1 ? 144 : 72;
    frameLength = Math.floor((coefficient * bitrate * 1000) / sampleRate) + padding;
  }

  return {
    offset,
    bitrate,
    sampleRate,
    frameLength,
    samplesPerFrame,
    version,
    layer,
    channelMode,
  };
}

interface Id3Result {
  metadata: AudioMetadata;
  audioStart: number;
}

function parseId3v2Frame(
  body: Uint8Array,
  id: string,
  metadata: AudioMetadata,
): void {
  if (!body.length) return;

  switch (id) {
    case 'TIT2':
    case 'TT2':
      metadata.title = decodeEncodedText(body.subarray(1), body[0]);
      break;
    case 'TPE1':
    case 'TP1':
      metadata.artist = decodeEncodedText(body.subarray(1), body[0]);
      break;
    case 'TALB':
    case 'TAL':
      metadata.album = decodeEncodedText(body.subarray(1), body[0]);
      break;
    case 'TPE2':
    case 'TP2':
      metadata.albumArtist = decodeEncodedText(body.subarray(1), body[0]);
      break;
    case 'TRCK':
    case 'TRK':
      metadata.track = parseNumber(decodeEncodedText(body.subarray(1), body[0]));
      break;
    case 'TPOS':
    case 'TPA':
      metadata.disc = parseNumber(decodeEncodedText(body.subarray(1), body[0]));
      break;
    case 'TYER':
    case 'TYE':
    case 'TDRC':
      metadata.year = parseYear(decodeEncodedText(body.subarray(1), body[0]));
      break;
    case 'TCON':
    case 'TCO':
      metadata.genre = decodeEncodedText(body.subarray(1), body[0]).replace(/^\(\d+\)/, '');
      break;
    case 'APIC':
    case 'PIC': {
      if (metadata.artwork) break;
      const encoding = body[0];
      let cursor = 1;
      let mime: string;
      if (id === 'PIC') {
        mime = `image/${ascii(body, cursor, 3).toLowerCase()}`;
        cursor += 3;
      } else {
        const mimeResult = readCString(body, cursor, 0);
        mime = mimeResult.value || 'image/jpeg';
        cursor = mimeResult.next;
      }
      const pictureType = body[cursor] ?? 0;
      cursor += 1;
      const description = readCString(body, cursor, encoding);
      cursor = description.next;
      const data = body.subarray(cursor);
      if (data.length > 0 && data.length <= MAX_ARTWORK_BYTES) {
        // Prefer front covers, but keep the first image otherwise.
        if (pictureType === 3 || !metadata.artwork) {
          metadata.artwork = { mime, data };
        }
      }
      break;
    }
    default:
      break;
  }
}

async function parseId3v2(reader: RangeReader): Promise<Id3Result> {
  const metadata: AudioMetadata = {};
  const header = await reader.read(0, 10);
  if (header.length < 10 || ascii(header, 0, 3) !== 'ID3') {
    return { metadata, audioStart: 0 };
  }

  const version = header[3];
  const flags = header[5];
  const tagSize = syncSafe(header, 6);
  const audioStart = 10 + tagSize;

  const raw = await reader.read(10, Math.min(tagSize, MAX_TAG_BYTES));
  let cursor = 0;

  if (flags & 0x40) {
    // Extended header. v2.3 stores a plain 32-bit size, v2.4 a syncsafe one.
    if (version >= 4) {
      cursor += syncSafe(raw, 0) + 4;
    } else {
      cursor += u32be(raw, 0) + 4;
    }
  }

  while (cursor + 6 <= raw.length) {
    let id: string;
    let size: number;
    let frameHeaderSize: number;

    if (version === 2) {
      id = ascii(raw, cursor, 3);
      size = u24be(raw, cursor + 3);
      frameHeaderSize = 6;
    } else {
      id = ascii(raw, cursor, 4);
      size = version >= 4 ? syncSafe(raw, cursor + 4) : u32be(raw, cursor + 4);
      frameHeaderSize = 10;
    }

    if (!/^[A-Z0-9]{3,4}$/.test(id) || size <= 0) break;
    const bodyStart = cursor + frameHeaderSize;
    const bodyEnd = Math.min(raw.length, bodyStart + size);
    if (bodyStart >= raw.length) break;

    parseId3v2Frame(raw.subarray(bodyStart, bodyEnd), id, metadata);
    cursor = bodyStart + size;
  }

  return { metadata, audioStart };
}

async function parseId3v1(reader: RangeReader, metadata: AudioMetadata): Promise<boolean> {
  if (reader.size === Number.MAX_SAFE_INTEGER) return false;
  const raw = await reader.read(reader.size - 128, 128);
  if (raw.length < 128 || ascii(raw, 0, 3) !== 'TAG') return false;

  metadata.title = metadata.title || decodeLatin1(raw.subarray(3, 33)).trim();
  metadata.artist = metadata.artist || decodeLatin1(raw.subarray(33, 63)).trim();
  metadata.album = metadata.album || decodeLatin1(raw.subarray(63, 93)).trim();
  metadata.year = metadata.year || parseYear(decodeLatin1(raw.subarray(93, 97)));
  const comment = raw.subarray(97, 127);
  if (comment[28] === 0 && comment[29] !== 0) {
    metadata.track = metadata.track || comment[29];
  }
  return true;
}

interface Mp3AudioInfo {
  duration: number;
  sampleRate: number;
  bitrate: number;
}

function estimateMp3AudioInfo(
  reader: RangeReader,
  audioStart: number,
  fileSize: number,
  hasId3v1: boolean,
): Promise<Mp3AudioInfo> {
  return (async () => {
    const window = await reader.read(
      audioStart,
      Math.min(256 * 1024, Math.max(0, fileSize - audioStart)),
    );
    const limit = Math.max(0, window.length - 4);
    for (let offset = 0; offset < limit; offset++) {
      const frame = parseMp3FrameHeader(window, offset);
      if (!frame) continue;

      const audioBytes =
        fileSize > audioStart
          ? fileSize - audioStart - (hasId3v1 ? 128 : 0)
          : 0;

      let duration = 0;
      const sideInfo =
        frame.version === 1
          ? frame.channelMode === 3
            ? 17
            : 32
          : frame.channelMode === 3
          ? 9
          : 17;
      const xingOffset = frame.offset + 4 + sideInfo;
      if (xingOffset + 16 <= window.length) {
        const marker = ascii(window, xingOffset, 4);
        if (marker === 'Xing' || marker === 'Info') {
          const flags = u32be(window, xingOffset + 4);
          if (flags & 0x01) {
            const frames = u32be(window, xingOffset + 8);
            if (frames > 0) {
              duration = (frames * frame.samplesPerFrame) / frame.sampleRate;
            }
          }
        }
      }

      if (!duration && frame.bitrate > 0 && audioBytes > 0) {
        duration = (audioBytes * 8) / (frame.bitrate * 1000);
      }

      // Average bitrate handles VBR files much better than the first frame's
      // advertised bitrate.
      const bitrate =
        duration > 0 && audioBytes > 0
          ? Math.round((audioBytes * 8) / duration / 1000)
          : frame.bitrate;

      return { duration, sampleRate: frame.sampleRate, bitrate };
    }
    return { duration: 0, sampleRate: 0, bitrate: 0 };
  })();
}

async function parseMp3(reader: RangeReader): Promise<AudioMetadata> {
  const { metadata, audioStart } = await parseId3v2(reader);
  const hasV1 = await parseId3v1(reader, metadata);
  const size = reader.size === Number.MAX_SAFE_INTEGER ? 0 : reader.size;
  const info = await estimateMp3AudioInfo(reader, audioStart, size, hasV1);
  metadata.duration = info.duration;
  metadata.sampleRate = info.sampleRate;
  metadata.bitrate = info.bitrate;
  return metadata;
}

// ─── FLAC ────────────────────────────────────────────────────────────────────

function parseVorbisComments(bytes: Uint8Array, offset: number): Record<string, string> {
  const comments: Record<string, string> = {};
  let cursor = offset;
  if (cursor + 4 > bytes.length) return comments;
  const vendorLength = u32le(bytes, cursor);
  cursor += 4 + vendorLength;
  if (cursor + 4 > bytes.length) return comments;
  const count = u32le(bytes, cursor);
  cursor += 4;

  for (let i = 0; i < count && cursor + 4 <= bytes.length; i++) {
    const length = u32le(bytes, cursor);
    cursor += 4;
    const end = Math.min(bytes.length, cursor + length);
    const entry = decodeUtf8(bytes.subarray(cursor, end));
    cursor = end;
    const separator = entry.indexOf('=');
    if (separator <= 0) continue;
    const key = entry.slice(0, separator).toUpperCase();
    const value = entry.slice(separator + 1).trim();
    if (value && !comments[key]) comments[key] = value;
  }
  return comments;
}

function applyVorbisComments(metadata: AudioMetadata, comments: Record<string, string>): void {
  metadata.title = metadata.title || comments.TITLE || comments.TRACKTITLE;
  metadata.artist = metadata.artist || comments.ARTIST;
  metadata.album = metadata.album || comments.ALBUM;
  metadata.albumArtist = metadata.albumArtist || comments.ALBUMARTIST || comments['ALBUM ARTIST'];
  metadata.track = metadata.track || parseNumber(comments.TRACKNUMBER);
  metadata.disc = metadata.disc || parseNumber(comments.DISCNUMBER);
  metadata.year = metadata.year || parseYear(comments.DATE || comments.YEAR);
  metadata.genre = metadata.genre || comments.GENRE;
}

async function parseFlac(reader: RangeReader): Promise<AudioMetadata> {
  const metadata: AudioMetadata = {};
  const header = await reader.read(0, 4);
  if (ascii(header, 0, 4) !== 'fLaC') return metadata;

  let cursor = 4;
  let guard = 0;
  while (cursor + 4 <= reader.size && guard++ < 128) {
    const blockHeader = await reader.read(cursor, 4);
    if (blockHeader.length < 4) break;
    const last = (blockHeader[0] & 0x80) !== 0;
    const type = blockHeader[0] & 0x7f;
    const length = u24be(blockHeader, 1);
    if (length < 0) break;

    if (type === 0 && length >= 34) {
      const info = await reader.read(cursor + 4, 34);
      if (info.length >= 34) {
        const sampleRate =
          ((info[10] ?? 0) << 12) | ((info[11] ?? 0) << 4) | ((info[12] ?? 0) >> 4);
        // 5 bits straddle the bottom of byte 12 and the top of byte 13 and
        // store bits-per-sample minus one.
        const bitDepth =
          ((((info[12] ?? 0) & 0x01) << 4) |
            ((info[13] ?? 0) >> 4)) +
          1;
        const totalSamples =
          ((info[13] ?? 0) & 0x0f) * 0x100000000 +
          ((info[14] ?? 0) << 24) +
          ((info[15] ?? 0) << 16) +
          ((info[16] ?? 0) << 8) +
          (info[17] ?? 0);
        metadata.sampleRate = sampleRate;
        metadata.bitDepth = bitDepth;
        if (sampleRate > 0 && totalSamples > 0) {
          metadata.duration = totalSamples / sampleRate;
        }
      }
    } else if (type === 4) {
      const data = await reader.read(cursor + 4, Math.min(length, MAX_TAG_BYTES));
      applyVorbisComments(metadata, parseVorbisComments(data, 0));
    } else if (type === 6 && !metadata.artwork) {
      const data = await reader.read(cursor + 4, Math.min(length, MAX_ARTWORK_BYTES + 1024));
      let pos = 4; // picture type
      const mimeLength = u32be(data, pos);
      pos += 4;
      const mime = ascii(data, pos, mimeLength);
      pos += mimeLength;
      const descriptionLength = u32be(data, pos);
      pos += 4 + descriptionLength;
      pos += 16; // width, height, depth, colors
      const artLength = u32be(data, pos);
      pos += 4;
      if (artLength > 0 && artLength <= MAX_ARTWORK_BYTES && pos + artLength <= data.length) {
        metadata.artwork = {
          mime: mime || 'image/jpeg',
          data: data.slice(pos, pos + artLength),
        };
      }
    }

    cursor += 4 + length;
    if (last) break;
  }

  if (
    metadata.duration &&
    metadata.duration > 0 &&
    reader.size !== Number.MAX_SAFE_INTEGER
  ) {
    metadata.bitrate = Math.round(
      (reader.size * 8) / metadata.duration / 1000,
    );
  }

  return metadata;
}

// ─── MP4 / M4A ───────────────────────────────────────────────────────────────

interface Atom {
  type: string;
  contentStart: number;
  contentEnd: number;
}

async function readAtom(reader: RangeReader, offset: number, end: number): Promise<Atom | null> {
  if (offset + 8 > end) return null;
  const header = await reader.read(offset, 16);
  if (header.length < 8) return null;
  let size = u32be(header, 0);
  const type = ascii(header, 4, 4);
  let headerSize = 8;
  if (size === 1) {
    if (header.length < 16) return null;
    size = u64be(header, 8);
    headerSize = 16;
  } else if (size === 0) {
    size = end - offset;
  }
  if (size < headerSize) return null;
  const contentEnd = Math.min(end, offset + size);
  return { type, contentStart: offset + headerSize, contentEnd };
}

async function findAtom(
  reader: RangeReader,
  start: number,
  end: number,
  type: string,
): Promise<Atom | null> {
  let cursor = start;
  let guard = 0;
  while (cursor + 8 <= end && guard++ < 4096) {
    const atom = await readAtom(reader, cursor, end);
    if (!atom) return null;
    if (atom.type === type) return atom;
    cursor = atom.contentEnd;
    if (atom.contentEnd <= atom.contentStart) break;
  }
  return null;
}

function mp4Text(bytes: Uint8Array): string {
  return decodeUtf8(bytes).trim();
}

function parseMp4TrackNumber(bytes: Uint8Array): number {
  if (bytes.length >= 4) return u16be(bytes, 2);
  return 0;
}

/** Walk moov → trak → mdia → minf → stbl → stsd for the audio sample entry. */
async function findMp4AudioSampleEntry(
  reader: RangeReader,
  moov: Atom,
): Promise<Atom | null> {
  let cursor = moov.contentStart;
  let guard = 0;
  while (cursor + 8 <= moov.contentEnd && guard++ < 64) {
    const trak = await readAtom(reader, cursor, moov.contentEnd);
    if (!trak) return null;
    cursor = trak.contentEnd;
    if (trak.type !== 'trak') continue;

    const mdia = await findAtom(
      reader,
      trak.contentStart,
      trak.contentEnd,
      'mdia',
    );
    if (!mdia) continue;

    const hdlr = await findAtom(
      reader,
      mdia.contentStart,
      mdia.contentEnd,
      'hdlr',
    );
    if (!hdlr) continue;
    const handler = await reader.read(hdlr.contentStart, 12);
    if (handler.length < 12 || ascii(handler, 8, 4) !== 'soun') continue;

    const minf = await findAtom(
      reader,
      mdia.contentStart,
      mdia.contentEnd,
      'minf',
    );
    if (!minf) continue;
    const stbl = await findAtom(
      reader,
      minf.contentStart,
      minf.contentEnd,
      'stbl',
    );
    if (!stbl) continue;
    const stsd = await findAtom(
      reader,
      stbl.contentStart,
      stbl.contentEnd,
      'stsd',
    );
    if (!stsd) continue;

    // stsd is a full box: 4 bytes version/flags, 4 bytes entry count.
    return readAtom(reader, stsd.contentStart + 8, stsd.contentEnd);
  }
  return null;
}

async function parseMp4(reader: RangeReader): Promise<AudioMetadata> {
  const metadata: AudioMetadata = {};

  const moov = await findAtom(reader, 0, reader.size, 'moov');
  if (!moov) return metadata;

  const mvhd = await findAtom(reader, moov.contentStart, moov.contentEnd, 'mvhd');
  if (mvhd) {
    const data = await reader.read(mvhd.contentStart, Math.min(120, mvhd.contentEnd - mvhd.contentStart));
    if (data.length >= 20) {
      const version = data[0];
      const timescale = version === 1 ? u32be(data, 20) : u32be(data, 12);
      const duration = version === 1 ? u64be(data, 24) : u32be(data, 16);
      if (timescale > 0 && duration > 0) {
        metadata.duration = duration / timescale;
      }
    }
  }

  const sampleEntry = await findMp4AudioSampleEntry(reader, moov);
  if (sampleEntry) {
    const data = await reader.read(sampleEntry.contentStart, 28);
    if (data.length >= 28) {
      const sampleSize = u16be(data, 18);
      const sampleRate = u32be(data, 24) >>> 16;
      if (sampleRate > 0) metadata.sampleRate = sampleRate;
      // The sample-size field is only a true bit depth for lossless codecs.
      if (
        (sampleEntry.type === 'alac' || sampleEntry.type === 'fLaC') &&
        sampleSize > 0
      ) {
        metadata.bitDepth = sampleSize;
      }
    }
  }

  if (
    metadata.duration &&
    metadata.duration > 0 &&
    reader.size !== Number.MAX_SAFE_INTEGER
  ) {
    metadata.bitrate = Math.round(
      (reader.size * 8) / metadata.duration / 1000,
    );
  }

  const udta = await findAtom(reader, moov.contentStart, moov.contentEnd, 'udta');
  if (!udta) return metadata;
  const meta = await findAtom(reader, udta.contentStart, udta.contentEnd, 'meta');
  if (!meta) return metadata;
  // `meta` is a full box: 4 bytes of version/flags before its children.
  const ilst = await findAtom(reader, meta.contentStart + 4, meta.contentEnd, 'ilst');
  if (!ilst) return metadata;

  let cursor = ilst.contentStart;
  let guard = 0;
  while (cursor + 8 <= ilst.contentEnd && guard++ < 256) {
    const item = await readAtom(reader, cursor, ilst.contentEnd);
    if (!item) break;
    cursor = item.contentEnd;

    const dataAtom = await findAtom(reader, item.contentStart, item.contentEnd, 'data');
    if (!dataAtom) continue;
    const raw = await reader.read(
      dataAtom.contentStart,
      Math.min(dataAtom.contentEnd - dataAtom.contentStart, MAX_ARTWORK_BYTES + 16),
    );
    if (raw.length < 8) continue;
    const dataType = u32be(raw, 0) & 0x00ffffff;
    const payload = raw.subarray(8);

    switch (item.type) {
      case '\u00a9nam':
        metadata.title = metadata.title || mp4Text(payload);
        break;
      case '\u00a9ART':
        metadata.artist = metadata.artist || mp4Text(payload);
        break;
      case 'aART':
        metadata.albumArtist = metadata.albumArtist || mp4Text(payload);
        break;
      case '\u00a9alb':
        metadata.album = metadata.album || mp4Text(payload);
        break;
      case '\u00a9day':
        metadata.year = metadata.year || parseYear(mp4Text(payload));
        break;
      case '\u00a9gen':
        metadata.genre = metadata.genre || mp4Text(payload);
        break;
      case 'trkn':
        metadata.track = metadata.track || parseMp4TrackNumber(payload);
        break;
      case 'disk':
        metadata.disc = metadata.disc || parseMp4TrackNumber(payload);
        break;
      case 'covr':
        if (!metadata.artwork && payload.length > 0 && payload.length <= MAX_ARTWORK_BYTES) {
          metadata.artwork = {
            mime: dataType === 14 ? 'image/png' : 'image/jpeg',
            data: payload,
          };
        }
        break;
      default:
        break;
    }
  }

  return metadata;
}

// ─── Ogg / Opus ──────────────────────────────────────────────────────────────

async function parseOgg(reader: RangeReader): Promise<AudioMetadata> {
  const metadata: AudioMetadata = {};
  const prefix = await reader.read(0, Math.min(MAX_PREFIX_BYTES, reader.size));

  let sampleRate = 0;
  const vorbisId = ascii(prefix, 0, 7) === '\x01vorbis' ? 0 : indexOfAscii(prefix, '\x01vorbis');
  const opusHead = ascii(prefix, 0, 8) === 'OpusHead' ? 0 : indexOfAscii(prefix, 'OpusHead');

  let commentOffset = -1;
  let commentHeaderSize = 0;

  if (vorbisId >= 0) {
    if (vorbisId + 16 <= prefix.length) {
      sampleRate = u32le(prefix, vorbisId + 12);
    }
    if (vorbisId + 24 <= prefix.length) {
      // Nominal bitrate is a signed field; -1 means it was not set.
      const nominalBitrate = u32le(prefix, vorbisId + 20);
      if (nominalBitrate > 0 && nominalBitrate <= 10_000_000) {
        metadata.bitrate = Math.round(nominalBitrate / 1000);
      }
    }
    commentOffset = indexOfAscii(prefix, '\x03vorbis');
    commentHeaderSize = 7;
  } else if (opusHead >= 0) {
    sampleRate = 48000;
    commentOffset = indexOfAscii(prefix, 'OpusTags');
    commentHeaderSize = 8;
  }

  if (commentOffset >= 0) {
    applyVorbisComments(
      metadata,
      parseVorbisComments(prefix, commentOffset + commentHeaderSize),
    );
  }

  if (!sampleRate) sampleRate = 44100;
  metadata.sampleRate = sampleRate;

  if (reader.size !== Number.MAX_SAFE_INTEGER) {
    const tailLength = Math.min(MAX_TAIL_BYTES, reader.size);
    const tail = await reader.read(reader.size - tailLength, tailLength);
    let lastPage = -1;
    for (let i = tail.length - 4; i >= 0; i--) {
      if (
        tail[i] === 0x4f &&
        tail[i + 1] === 0x67 &&
        tail[i + 2] === 0x67 &&
        tail[i + 3] === 0x53
      ) {
        lastPage = i;
        break;
      }
    }
    if (lastPage >= 0 && lastPage + 14 <= tail.length) {
      let granule = 0;
      for (let i = 0; i < 8; i++) {
        granule += (tail[lastPage + 6 + i] ?? 0) * Math.pow(2, 8 * i);
      }
      if (granule > 0) {
        let preSkip = 0;
        if (opusHead >= 0 && opusHead + 12 <= prefix.length) {
          preSkip = u16le(prefix, opusHead + 10);
        }
        metadata.duration = Math.max(0, (granule - preSkip) / sampleRate);
      }
    }
  }

  // Opus does not advertise a nominal bitrate; Vorbis sometimes leaves it at 0.
  if (!metadata.bitrate && metadata.duration && metadata.duration > 0) {
    metadata.bitrate = Math.round(
      (reader.size * 8) / metadata.duration / 1000,
    );
  }

  return metadata;
}

function indexOfAscii(bytes: Uint8Array, needle: string): number {
  const limit = bytes.length - needle.length;
  for (let i = 0; i <= limit; i++) {
    let match = true;
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + j] !== needle.charCodeAt(j)) {
        match = false;
        break;
      }
    }
    if (match) return i;
  }
  return -1;
}

// ─── WAV ─────────────────────────────────────────────────────────────────────

async function parseWav(reader: RangeReader): Promise<AudioMetadata> {
  const metadata: AudioMetadata = {};
  const data = await reader.read(0, Math.min(MAX_PREFIX_BYTES, reader.size));
  if (ascii(data, 0, 4) !== 'RIFF' || ascii(data, 8, 4) !== 'WAVE') return metadata;

  let cursor = 12;
  let byteRate = 0;
  let guard = 0;
  while (cursor + 8 <= data.length && guard++ < 256) {
    const id = ascii(data, cursor, 4);
    const size = u32le(data, cursor + 4);
    const contentStart = cursor + 8;

    if (id === 'fmt ' && contentStart + 16 <= data.length) {
      const sampleRate = u32le(data, contentStart + 4);
      byteRate = u32le(data, contentStart + 8);
      const bitDepth = u16le(data, contentStart + 14);
      if (sampleRate > 0) metadata.sampleRate = sampleRate;
      if (bitDepth > 0) metadata.bitDepth = bitDepth;
      if (byteRate > 0) metadata.bitrate = Math.round((byteRate * 8) / 1000);
    } else if (id === 'data') {
      if (byteRate > 0 && size > 0) metadata.duration = size / byteRate;
      break;
    } else if (id === 'LIST' && ascii(data, contentStart, 4) === 'INFO') {
      let info = contentStart + 4;
      let infoGuard = 0;
      while (info + 8 <= data.length && infoGuard++ < 128) {
        const infoId = ascii(data, info, 4);
        const infoSize = u32le(data, info + 4);
        const text = decodeUtf8(data.subarray(info + 8, Math.min(data.length, info + 8 + infoSize))).trim();
        switch (infoId) {
          case 'INAM':
            metadata.title = metadata.title || text;
            break;
          case 'IART':
            metadata.artist = metadata.artist || text;
            break;
          case 'IPRD':
            metadata.album = metadata.album || text;
            break;
          case 'ITRK':
            metadata.track = metadata.track || parseNumber(text);
            break;
          case 'ICRD':
            metadata.year = metadata.year || parseYear(text);
            break;
          case 'IGNR':
            metadata.genre = metadata.genre || text;
            break;
          default:
            break;
        }
        info = info + 8 + infoSize + (infoSize % 2);
      }
    }

    cursor = contentStart + size + (size % 2);
  }

  return metadata;
}

// ─── Public API ──────────────────────────────────────────────────────────────

function extensionOf(name: string): string {
  const lastDot = name.lastIndexOf('.');
  return lastDot >= 0 ? name.slice(lastDot + 1).toLowerCase() : '';
}

export async function readAudioMetadata(uri: string, size: number, name: string): Promise<AudioMetadata> {
  const reader = new RangeReader(uri, size);
  const extension = extensionOf(name);

  try {
    switch (extension) {
      case 'mp3':
        return await parseMp3(reader);
      case 'flac':
        return await parseFlac(reader);
      case 'm4a':
      case 'm4b':
      case 'mp4':
      case 'aac':
        return await parseMp4(reader);
      case 'ogg':
      case 'oga':
      case 'opus':
        return await parseOgg(reader);
      case 'wav':
      case 'wave':
        return await parseWav(reader);
      default:
        return {};
    }
  } catch (error) {
    console.warn('[LocalMedia] Failed to read tags for', name, error);
    return {};
  }
}

function titleFromFileName(name: string): string {
  const withoutExtension = name.replace(/\.[^.]+$/, '');
  return withoutExtension.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function resolveTrackMetadata(
  raw: AudioMetadata,
  fileName: string,
  parentFolderName: string,
): TrackMetadata {
  const fallbackTitle = titleFromFileName(fileName) || 'Unknown Track';

  // A very common naming scheme when tags are missing entirely. Resolve this
  // before albumArtist so it can inherit the inferred artist.
  let inferredArtist = '';
  let inferredTitle = '';
  if (!raw.artist && !raw.title) {
    const parts = fallbackTitle.split(' - ');
    if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
      inferredArtist = parts[0].trim();
      inferredTitle = parts[1].trim();
    }
  }

  const artist = raw.artist?.trim() || inferredArtist || 'Unknown Artist';

  return {
    title: raw.title?.trim() || inferredTitle || fallbackTitle,
    artist,
    album: raw.album?.trim() || parentFolderName || 'Unknown Album',
    albumArtist: raw.albumArtist?.trim() || artist,
    track: raw.track ?? 0,
    disc: raw.disc ?? 0,
    year: raw.year ?? 0,
    genre: raw.genre?.trim() || '',
    duration: raw.duration && Number.isFinite(raw.duration) ? Math.round(raw.duration) : 0,
    fileType: extensionOf(fileName).toUpperCase(),
    bitDepth:
      raw.bitDepth && Number.isFinite(raw.bitDepth) ? Math.round(raw.bitDepth) : 0,
    sampleRate:
      raw.sampleRate && Number.isFinite(raw.sampleRate)
        ? Math.round(raw.sampleRate)
        : 0,
    bitrate:
      raw.bitrate && Number.isFinite(raw.bitrate) ? Math.round(raw.bitrate) : 0,
    artwork: raw.artwork,
  };
}

export function localSongIdForUri(uri: string): string {
  // Two independent 32-bit FNV-style hashes give a stable 64-bit key. A single
  // 32-bit hash collides far too easily once a library has thousands of files.
  let first = 2166136261;
  let second = 2166136261 ^ 0x9e3779b9;

  for (let i = 0; i < uri.length; i++) {
    const code = uri.charCodeAt(i);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 2246822519);
  }

  const encode = (value: number) =>
    (value >>> 0).toString(16).padStart(8, '0');
  return `local:${encode(first)}${encode(second)}`;
}
