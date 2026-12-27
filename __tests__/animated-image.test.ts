import { animatedImageFormatFromBytes } from '../src/utils/animated-image';

function bytes(
  ...parts: (number[] | string | number | Uint8Array)[]
): Uint8Array {
  const out: number[] = [];
  for (const part of parts) {
    if (typeof part === 'string') {
      for (let i = 0; i < part.length; i += 1) out.push(part.charCodeAt(i));
    } else if (typeof part === 'number') {
      out.push(part);
    } else {
      for (const byte of part) out.push(byte);
    }
  }
  return new Uint8Array(out);
}

function le16(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff];
}

function le32(value: number): number[] {
  return [
    value & 0xff,
    (value >> 8) & 0xff,
    (value >> 16) & 0xff,
    (value >> 24) & 0xff,
  ];
}

/** One GIF image block: descriptor, LZW size byte, minimal data sub-blocks. */
function gifFrameBlock(): number[] {
  return [
    0x2c,
    0,
    0,
    0,
    0,
    ...le16(1),
    ...le16(1),
    0x00, // descriptor packed field: no local colour table
    0x02, // LZW minimum code size
    0x02,
    0x4c,
    0x01, // one sub-block of data
    0x00, // block terminator
  ];
}

function gif(frameCount: number, withLoopExtension = false): Uint8Array {
  const parts: (number[] | string | number)[] = [
    'GIF89a',
    le16(1),
    le16(1),
    0x00, // packed: no global colour table
    0x00, // background colour index
    0x00, // pixel aspect ratio
  ];

  if (withLoopExtension) {
    parts.push(0x21, 0xff, 0x0b, 'NETSCAPE2.0', 0x03, 0x01, 0x00, 0x00, 0x00);
  }

  for (let index = 0; index < frameCount; index += 1) {
    parts.push(gifFrameBlock());
  }
  parts.push(0x3b);

  return bytes(...parts);
}

function webp(
  options: { animatedChunk?: boolean; animationFlag?: boolean } = {},
): Uint8Array {
  const chunks: (number[] | string | number)[] = [];
  const vp8xFlags = options.animationFlag ? 0x02 : 0x00;

  chunks.push(
    'VP8X',
    le32(10),
    [vp8xFlags, 0, 0, 0],
    [0x3f, 0, 0],
    [0x3f, 0, 0],
  );

  if (options.animatedChunk) {
    chunks.push('ANIM', le32(6), [0, 0, 0, 0, 0, 0]);
  }

  chunks.push('VP8 ', le32(4), [0x00, 0x00, 0x00, 0x00]);

  const body = bytes('WEBP', ...chunks);
  const size = le32(body.length);
  return bytes('RIFF', size, body);
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function png(controlChunk: 'acTL' | null): Uint8Array {
  const parts: (number[] | string | number)[] = [
    PNG_SIGNATURE,
    le32(13),
    'IHDR',
    [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  if (controlChunk) {
    parts.push(le32(8), controlChunk, [0, 0, 0, 2, 0, 0, 0, 0], [0, 0, 0, 0]);
  }
  parts.push(le32(4), 'IDAT', [0, 0, 0, 0], [0, 0, 0, 0]);
  return bytes(...parts);
}

describe('animatedImageFormatFromBytes', () => {
  it('detects a multi-frame GIF', () => {
    expect(animatedImageFormatFromBytes(gif(2))).toBe('gif');
    expect(animatedImageFormatFromBytes(gif(8))).toBe('gif');
  });

  it('detects a looping GIF with an application extension', () => {
    expect(animatedImageFormatFromBytes(gif(3, true))).toBe('gif');
  });

  it('treats a single-frame GIF as still', () => {
    expect(animatedImageFormatFromBytes(gif(1))).toBeNull();
  });

  it('detects animated WebP by VP8X flag or ANIM chunk', () => {
    expect(animatedImageFormatFromBytes(webp({ animationFlag: true }))).toBe(
      'webp',
    );
    expect(animatedImageFormatFromBytes(webp({ animatedChunk: true }))).toBe(
      'webp',
    );
  });

  it('treats a still WebP as still', () => {
    expect(animatedImageFormatFromBytes(webp())).toBeNull();
  });

  it('ignores APNG, which Fresco cannot animate', () => {
    expect(animatedImageFormatFromBytes(png('acTL'))).toBeNull();
  });

  it('ignores still PNG and JPEG data', () => {
    expect(animatedImageFormatFromBytes(png(null))).toBeNull();
    expect(
      animatedImageFormatFromBytes(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0])),
    ).toBeNull();
  });

  it('returns null for truncated or empty data', () => {
    expect(animatedImageFormatFromBytes(new Uint8Array(0))).toBeNull();
    expect(animatedImageFormatFromBytes(gif(2).slice(0, 10))).toBeNull();
    expect(
      animatedImageFormatFromBytes(webp({ animationFlag: true }).slice(0, 14)),
    ).toBeNull();
  });
});
