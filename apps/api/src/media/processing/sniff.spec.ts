import { describe, expect, it } from 'vitest';
import { sniffContentType, typeAgrees } from './sniff';

function bytes(...parts: (number[] | string)[]): Uint8Array {
  const chunks = parts.map((part) =>
    typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part),
  );
  return Buffer.concat([...chunks, Buffer.alloc(16)]);
}

const SIZE = [0x00, 0x00, 0x00, 0x18];

describe('sniffContentType', () => {
  it('detects the accepted image types from their magic numbers', () => {
    expect(sniffContentType(bytes([0xff, 0xd8, 0xff, 0xe1]))).toBe('image/jpeg');
    expect(sniffContentType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      'image/png',
    );
    expect(sniffContentType(bytes('GIF89a'))).toBe('image/gif');
    expect(sniffContentType(bytes('GIF87a'))).toBe('image/gif');
    expect(sniffContentType(bytes('RIFF', [1, 2, 3, 4], 'WEBPVP8 '))).toBe('image/webp');
  });

  it('detects MP4 and QuickTime from the ftyp brand', () => {
    expect(sniffContentType(bytes(SIZE, 'ftypisom'))).toBe('video/mp4');
    expect(sniffContentType(bytes(SIZE, 'ftypmp42'))).toBe('video/mp4');
    expect(sniffContentType(bytes(SIZE, 'ftypqt  '))).toBe('video/quicktime');
    expect(sniffContentType(bytes(SIZE, 'moov'))).toBe('video/quicktime');
  });

  it('refuses HEIC, AVIF, a RIFF that is not WebP, text, and a file that is too short', () => {
    expect(sniffContentType(bytes(SIZE, 'ftypheic'))).toBeNull();
    expect(sniffContentType(bytes(SIZE, 'ftypavif'))).toBeNull();
    expect(sniffContentType(bytes('RIFF', [1, 2, 3, 4], 'AVI LIST'))).toBeNull();
    expect(sniffContentType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffContentType(Buffer.from([0xff, 0xd8]))).toBeNull();
    expect(sniffContentType(Buffer.alloc(0))).toBeNull();
  });

  it('ignores the declared type: a PNG named .jpg is a PNG', () => {
    const png = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(sniffContentType(png)).toBe('image/png');
    expect(typeAgrees('image/png', 'image/jpeg')).toBe(false);
  });
});

describe('typeAgrees', () => {
  it('needs the exact type for an image', () => {
    expect(typeAgrees('image/jpeg', 'image/jpeg')).toBe(true);
    expect(typeAgrees('image/gif', 'image/png')).toBe(false);
    expect(typeAgrees('image/webp', 'video/mp4')).toBe(false);
    expect(typeAgrees('video/mp4', 'image/gif')).toBe(false);
  });

  it('accepts MP4 for QuickTime and QuickTime for MP4 (one container family)', () => {
    expect(typeAgrees('video/quicktime', 'video/mp4')).toBe(true);
    expect(typeAgrees('video/mp4', 'video/quicktime')).toBe(true);
  });
});
