import sharp from 'sharp';
import { sharpFailure } from './media-errors';
import type { ImageFacts, ImagePlan, VariantPlan } from './variant-plan';
import { orientedSize } from './variant-plan';

/**
 * Section 15.7: a memory barrier against a decompression bomb. 64 megapixels accept the photos of current
 * phones (48 MP) and refuse larger images with `TOO_LARGE`.
 */
export const MAX_INPUT_PIXELS = 64_000_000;
export const WEBP_QUALITY = 80;

// The worker processes one file at a time: no cache of decoded images, and a small libvips thread pool.
sharp.cache(false);
sharp.concurrency(2);

/** One encoded file and its size in pixels. */
export interface EncodedVariant {
  body: Buffer;
  width: number;
  height: number;
}

export interface StillImageVariants {
  thumb: EncodedVariant;
  full: EncodedVariant;
}

const INPUT_OPTIONS: sharp.SharpOptions = {
  limitInputPixels: MAX_INPUT_PIXELS,
  failOn: 'error',
  sequentialRead: true,
};

/**
 * The sharp steps. Each output is WebP, auto-rotated from the EXIF orientation, with all the metadata
 * removed (sharp writes no EXIF, XMP, or IPTC unless `withMetadata` is called), and never enlarged.
 */
export class ImageProcessor {
  constructor(private readonly timeoutSeconds: number) {}

  /** The facts of the first frame, from the headers only (no full decode). */
  async facts(bytes: Buffer): Promise<ImageFacts> {
    let metadata: sharp.Metadata;
    try {
      metadata = await sharp(bytes, INPUT_OPTIONS).metadata();
    } catch (error) {
      throw sharpFailure(error, 'image.metadata');
    }
    if (!metadata.width || !metadata.height || !metadata.format) {
      throw sharpFailure(new Error('no size in the image header'), 'image.metadata');
    }
    return {
      width: metadata.width,
      height: metadata.height,
      orientation: metadata.orientation,
      format: metadata.format,
      animated: (metadata.pages ?? 1) > 1,
      hasPrivateMetadata: Boolean(metadata.exif ?? metadata.xmp ?? metadata.iptc),
    };
  }

  /** The thumbnail and the full image of a still image, as the plan tells. */
  async stillImage(bytes: Buffer, plan: ImagePlan, facts: ImageFacts): Promise<StillImageVariants> {
    const thumb = await this.variant(bytes, plan.thumb, facts, 'image.thumb');
    const full = await this.variant(bytes, plan.full, facts, 'image.full');
    return { thumb, full };
  }

  /** A WebP of any decoded image (the poster of a video), at its own size. */
  async toWebp(bytes: Buffer, step: string): Promise<EncodedVariant> {
    return this.resize(bytes, Number.MAX_SAFE_INTEGER, step);
  }

  private async variant(
    bytes: Buffer,
    plan: VariantPlan,
    facts: ImageFacts,
    step: string,
  ): Promise<EncodedVariant> {
    if (plan.mode === 'copy') {
      const size = orientedSize(facts.width, facts.height, facts.orientation);
      return { body: bytes, width: size.width, height: size.height };
    }
    return this.resize(bytes, plan.maxSide, step);
  }

  private async resize(bytes: Buffer, maxSide: number, step: string): Promise<EncodedVariant> {
    try {
      const pipeline = sharp(bytes, INPUT_OPTIONS)
        .rotate()
        .timeout({ seconds: this.timeoutSeconds });
      if (maxSide < Number.MAX_SAFE_INTEGER) {
        pipeline.resize({
          width: maxSide,
          height: maxSide,
          fit: 'inside',
          withoutEnlargement: true,
        });
      }
      const { data, info } = await pipeline
        .webp({ quality: WEBP_QUALITY })
        .toBuffer({ resolveWithObject: true });
      return { body: data, width: info.width, height: info.height };
    } catch (error) {
      throw sharpFailure(error, step);
    }
  }
}
