/**
 * Container sniffing for animated images.
 *
 * React Native cannot answer "is this image animated?": `Image` reports
 * intrinsic size only, and Fresco decides to animate from the bytes it decodes.
 * Both formats Fresco can actually animate (GIF and animated WebP) advertise
 * themselves in the first kilobytes of the file, so we read the container
 * ourselves instead of asking the native layer.
 *
 * APNG is deliberately not reported. Fresco ships no APNG decoder, so knowing
 * about one would only let us swap in an image that never moves.
 */

export type AnimatedImageFormat = 'gif' | 'webp';

/** Returns the animated format of `bytes`, or null for still images. */
export function animatedImageFormatFromBytes(
  bytes: Uint8Array,
): AnimatedImageFormat | null {
  if (isAnimatedGif(bytes)) return 'gif';
  if (isAnimatedWebp(bytes)) return 'webp';
  return null;
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let value = '';
  for (let i = offset; i < offset + length && i < bytes.length; i += 1) {
    value += String.fromCharCode(bytes[i]);
  }
  return value;
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.length) return -1;
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

/**
 * Walks the GIF block structure and stops as soon as a second image
 * descriptor shows up. A plain byte search is not enough: 0x2c also appears
 * inside LZW data and colour tables.
 */
function isAnimatedGif(bytes: Uint8Array): boolean {
  if (bytes.length < 14) return false;

  const signature = ascii(bytes, 0, 6);
  if (signature !== 'GIF87a' && signature !== 'GIF89a') return false;

  // Header (6) + logical screen descriptor (7).
  let offset = 13;
  const screenPacked = bytes[10];
  if (screenPacked & 0x80) {
    offset += 3 * (1 << ((screenPacked & 0x07) + 1)); // global colour table
  }

  let frames = 0;
  while (offset >= 0 && offset < bytes.length) {
    const marker = bytes[offset++];

    if (marker === 0x3b) return false; // trailer before a second frame
    if (marker === 0x21) {
      offset += 1; // extension label, then sub-blocks
      offset = skipSubBlocks(bytes, offset);
      continue;
    }
    if (marker !== 0x2c) return false; // not a block we understand

    frames += 1;
    if (frames > 1) return true;

    if (offset + 9 > bytes.length) return false;
    const imagePacked = bytes[offset + 8];
    offset += 9; // image descriptor
    if (imagePacked & 0x80) {
      offset += 3 * (1 << ((imagePacked & 0x07) + 1)); // local colour table
    }
    offset += 1; // LZW minimum code size
    offset = skipSubBlocks(bytes, offset);
  }

  return false;
}

/** Advances past a GIF sub-block chain, or returns -1 when data runs out. */
function skipSubBlocks(bytes: Uint8Array, start: number): number {
  let offset = start;
  while (offset < bytes.length) {
    const size = bytes[offset++];
    if (size === 0) return offset;
    offset += size;
  }
  return -1;
}

function isAnimatedWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  if (ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP')
    return false;

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunk = ascii(bytes, offset, 4);
    const size = readUint32LE(bytes, offset + 4);
    if (size < 0) return false;

    if (chunk === 'ANIM') return true;
    if (chunk === 'VP8X' && offset + 8 < bytes.length) {
      // Flags byte: reserved, ICC, alpha, EXIF, XMP, animation, reserved.
      if (bytes[offset + 8] & 0x02) return true;
    }

    offset += 8 + size + (size & 1); // chunks are padded to even sizes
  }

  return false;
}
