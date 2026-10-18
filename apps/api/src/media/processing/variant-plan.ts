import type { SniffedType } from './sniff';

/** Section 15.3: the longest side of the thumbnail and of the full image, in pixels. */
export const THUMB_MAX_PX = 320;
export const FULL_MAX_PX = 960;

/** The facts of a decoded image that the plan reads (from `sharp().metadata()`). */
export interface ImageFacts {
  width: number;
  height: number;
  /** EXIF orientation (1 to 8). 5 to 8 turn the image by 90 degrees. */
  orientation?: number | undefined;
  /** The format that the decoder found (`jpeg`, `png`, `webp`, `gif`). */
  format: string;
  /** More than one frame (an animated GIF or WebP). */
  animated: boolean;
  /** EXIF, XMP, or IPTC blocks: they can hold a location, a name, or a device id. */
  hasPrivateMetadata: boolean;
}

/** How the processor makes one image variant. */
export type VariantPlan =
  /** Re-encode to WebP, auto-rotate, strip the metadata, fit inside a square of `maxSide`, never enlarge. */
  | { mode: 'resize'; maxSide: number }
  /** Store the original bytes (a clean WebP that needs no change). */
  | { mode: 'copy' };

export interface ImagePlan {
  thumb: VariantPlan;
  full: VariantPlan;
}

/** The three processing routes of a file. */
export type MediaRoute = 'image' | 'animated-gif' | 'video';

export function routeOf(sniffed: SniffedType, animated: boolean): MediaRoute {
  if (sniffed === 'video/mp4' || sniffed === 'video/quicktime') return 'video';
  if (sniffed === 'image/gif' && animated) return 'animated-gif';
  return 'image';
}

/** The size after the EXIF rotation: orientations 5 to 8 swap the width and the height. */
export function orientedSize(
  width: number,
  height: number,
  orientation?: number,
): { width: number; height: number } {
  return orientation !== undefined && orientation >= 5
    ? { width: height, height: width }
    : { width, height };
}

/**
 * The size of an image that fits inside a square of `maxSide`, with the same aspect ratio. It never enlarges
 * the image (`withoutEnlargement`, license term 4 of RepDB, section 15.2.1).
 */
export function fitInside(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** A RepDB original can go to the public bucket as it is: a still WebP with no private metadata and no rotation. */
export function canCopyOriginal(facts: ImageFacts): boolean {
  const size = orientedSize(facts.width, facts.height, facts.orientation);
  return (
    facts.format === 'webp' &&
    !facts.animated &&
    !facts.hasPrivateMetadata &&
    (facts.orientation === undefined || facts.orientation === 1) &&
    Math.max(size.width, size.height) <= FULL_MAX_PX
  );
}

/**
 * The variants of a still image (section 15.3):
 * - every image: a WebP thumbnail of 320 px and a WebP full image of 960 px, never enlarged;
 * - RepDB platform media (`source = REPDB_SOURCE`, section 15.2.1): the worker makes only the thumbnail and
 *   uses the 512 px original as the full image. A clean WebP original is copied; another original is
 *   converted to WebP at its own size (the 960 px limit never enlarges it).
 */
export function planImage(facts: ImageFacts, options: { repdb: boolean }): ImagePlan {
  const thumb: VariantPlan = { mode: 'resize', maxSide: THUMB_MAX_PX };
  if (options.repdb && canCopyOriginal(facts)) return { thumb, full: { mode: 'copy' } };
  return { thumb, full: { mode: 'resize', maxSide: FULL_MAX_PX } };
}
