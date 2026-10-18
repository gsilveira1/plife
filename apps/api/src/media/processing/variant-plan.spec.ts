import { describe, expect, it } from 'vitest';
import {
  FULL_MAX_PX,
  THUMB_MAX_PX,
  canCopyOriginal,
  fitInside,
  orientedSize,
  planImage,
  routeOf,
} from './variant-plan';
import type { ImageFacts } from './variant-plan';

const REPDB_WEBP: ImageFacts = {
  width: 512,
  height: 512,
  format: 'webp',
  animated: false,
  hasPrivateMetadata: false,
};

describe('fitInside', () => {
  it('scales the longest side down to the limit and keeps the aspect ratio', () => {
    expect(fitInside(4032, 3024, 960)).toEqual({ width: 960, height: 720 });
    expect(fitInside(3024, 4032, 320)).toEqual({ width: 240, height: 320 });
  });

  it('never enlarges an image smaller than the limit', () => {
    expect(fitInside(200, 100, THUMB_MAX_PX)).toEqual({ width: 200, height: 100 });
    expect(fitInside(512, 512, FULL_MAX_PX)).toEqual({ width: 512, height: 512 });
    expect(fitInside(320, 320, THUMB_MAX_PX)).toEqual({ width: 320, height: 320 });
  });

  it('keeps at least one pixel on a very thin image', () => {
    expect(fitInside(10_000, 2, 320)).toEqual({ width: 320, height: 1 });
  });
});

describe('orientedSize', () => {
  it('swaps the sides for the EXIF orientations 5 to 8 only', () => {
    expect(orientedSize(4032, 3024, 6)).toEqual({ width: 3024, height: 4032 });
    expect(orientedSize(4032, 3024, 3)).toEqual({ width: 4032, height: 3024 });
    expect(orientedSize(4032, 3024)).toEqual({ width: 4032, height: 3024 });
  });
});

describe('planImage', () => {
  it('makes a 320 px thumbnail and a 960 px full image for a trainer upload', () => {
    const plan = planImage(
      { ...REPDB_WEBP, width: 4000, height: 3000, format: 'jpeg' },
      {
        repdb: false,
      },
    );
    expect(plan).toEqual({
      thumb: { mode: 'resize', maxSide: 320 },
      full: { mode: 'resize', maxSide: 960 },
    });
  });

  it('re-encodes a clean WebP of a trainer: only RepDB media can be copied', () => {
    expect(planImage(REPDB_WEBP, { repdb: false }).full).toEqual({ mode: 'resize', maxSide: 960 });
  });

  it('makes only the thumbnail for RepDB and copies the clean 512 px WebP original as the full image', () => {
    expect(planImage(REPDB_WEBP, { repdb: true })).toEqual({
      thumb: { mode: 'resize', maxSide: 320 },
      full: { mode: 'copy' },
    });
  });

  it('converts a RepDB original that is not a clean WebP, and the 960 px limit never enlarges it', () => {
    const png = { ...REPDB_WEBP, format: 'png' };
    expect(planImage(png, { repdb: true }).full).toEqual({ mode: 'resize', maxSide: FULL_MAX_PX });
    expect(fitInside(png.width, png.height, FULL_MAX_PX)).toEqual({ width: 512, height: 512 });
  });
});

describe('canCopyOriginal', () => {
  it('refuses private metadata, a rotation, an animation, and an image larger than 960 px', () => {
    expect(canCopyOriginal(REPDB_WEBP)).toBe(true);
    expect(canCopyOriginal({ ...REPDB_WEBP, orientation: 1 })).toBe(true);
    expect(canCopyOriginal({ ...REPDB_WEBP, hasPrivateMetadata: true })).toBe(false);
    expect(canCopyOriginal({ ...REPDB_WEBP, orientation: 6 })).toBe(false);
    expect(canCopyOriginal({ ...REPDB_WEBP, animated: true })).toBe(false);
    expect(canCopyOriginal({ ...REPDB_WEBP, width: 2048, height: 2048 })).toBe(false);
  });
});

describe('routeOf', () => {
  it('sends an animated GIF to the video route and a still GIF to the image route', () => {
    expect(routeOf('image/gif', true)).toBe('animated-gif');
    expect(routeOf('image/gif', false)).toBe('image');
    expect(routeOf('image/webp', true)).toBe('image');
    expect(routeOf('video/quicktime', false)).toBe('video');
    expect(routeOf('video/mp4', false)).toBe('video');
  });
});
