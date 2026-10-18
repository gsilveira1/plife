import type { ExerciseMediaContentType } from '@personallife/contracts';
import { mediaKindOfContentType } from '@personallife/contracts';

/**
 * Section 15.7: the worker checks the type of the file from its first bytes (magic numbers), never from the
 * extension or the declared content type. Only the accepted types of an exercise media upload are known.
 */
export type SniffedType = ExerciseMediaContentType;

/** The sniffer reads only this many bytes. */
export const SNIFF_BYTES = 32;

/** ISO base media (MP4, QuickTime) brands of a QuickTime file. */
const QUICKTIME_BRANDS = new Set(['qt  ']);
/** ISO base media brands of an MP4 video (`isom`, `mp41`, `mp42`, `avc1`, `M4V `, `dash`, and so on). */
const MP4_BRANDS = new Set([
  'isom',
  'iso2',
  'iso4',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'avc1',
  'M4V ',
  'M4VP',
  'MSNV',
  'dash',
  'f4v ',
  'mmp4',
  '3gp4',
  '3gp5',
  '3gp6',
  '3g2a',
]);
/** Atoms that start an old QuickTime file that has no `ftyp` atom. */
const QUICKTIME_FIRST_ATOMS = new Set(['moov', 'mdat', 'wide', 'free', 'skip', 'pnot']);

function ascii(bytes: Uint8Array, start: number, length: number): string {
  if (bytes.length < start + length) return '';
  return Buffer.from(bytes.subarray(start, start + length)).toString('latin1');
}

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return bytes.length >= signature.length && signature.every((value, i) => bytes[i] === value);
}

/** The accepted type of the bytes, or null for an unknown or a refused type (for example HEIC or AVIF). */
export function sniffContentType(bytes: Uint8Array): SniffedType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  const gif = ascii(bytes, 0, 6);
  if (gif === 'GIF87a' || gif === 'GIF89a') return 'image/gif';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'image/webp';
  const atom = ascii(bytes, 4, 4);
  if (atom === 'ftyp') {
    const brand = ascii(bytes, 8, 4);
    if (QUICKTIME_BRANDS.has(brand)) return 'video/quicktime';
    if (MP4_BRANDS.has(brand)) return 'video/mp4';
    return null;
  }
  if (QUICKTIME_FIRST_ATOMS.has(atom)) return 'video/quicktime';
  return null;
}

/**
 * True when the sniffed type agrees with the declared type. An image must have exactly the declared type.
 * MP4 and QuickTime are the same container family (ISO base media), and phones write both with either
 * extension, so a video of one of the two types agrees with a declaration of the other.
 */
export function typeAgrees(sniffed: SniffedType, declared: ExerciseMediaContentType): boolean {
  if (sniffed === declared) return true;
  return (
    mediaKindOfContentType(sniffed) === 'VIDEO' && mediaKindOfContentType(declared) === 'VIDEO'
  );
}
