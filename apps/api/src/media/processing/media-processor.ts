import type { ExerciseMediaContentType, MediaVariantName } from '@personallife/contracts';
import { maxBytesOfContentType, mediaKindOfContentType } from '@personallife/contracts';
import type { EncodedVariant, ImageProcessor } from './image-processor';
import { MediaProcessingError } from './media-errors';
import { SNIFF_BYTES, sniffContentType, typeAgrees } from './sniff';
import { planImage, routeOf } from './variant-plan';
import type { VideoProcessor } from './video-processor';

/** The decoder name of each accepted image type (`sharp().metadata().format`). */
const SHARP_FORMAT: Partial<Record<ExerciseMediaContentType, string>> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export interface ProcessInput {
  bytes: Buffer;
  /** The type of the upload, from the raw key (`rawMediaKey`). */
  declaredType: ExerciseMediaContentType;
  /** The kind of the row (IMAGE or VIDEO). */
  rowKind: 'IMAGE' | 'VIDEO';
  /** RepDB platform media (section 15.2.1): only the thumbnail; the original is the full image. */
  repdb: boolean;
}

export interface ProcessedMedia {
  /** VIDEO for a video and for an animated GIF (section 15.3). */
  kind: 'IMAGE' | 'VIDEO';
  durationSec: number | null;
  variants: Partial<Record<MediaVariantName, EncodedVariant>>;
}

/** The pipeline port of the job handler. The tests can give a fake. */
export interface MediaPipelinePort {
  process(input: ProcessInput): Promise<ProcessedMedia>;
}

/**
 * The content checks and the routes of one file (section 15.3 and 15.7):
 * 1. the declared type agrees with the kind of the row, and the size obeys RN40;
 * 2. the first bytes give the real type, and it agrees with the declared type;
 * 3. a video and an animated GIF go to ffmpeg (MP4 + poster); a still image goes to sharp (thumb + full).
 * A bad file throws `MediaProcessingError` with its `MediaFailReason`.
 */
export class MediaProcessor implements MediaPipelinePort {
  constructor(
    private readonly images: ImageProcessor,
    private readonly videos: VideoProcessor,
  ) {}

  async process(input: ProcessInput): Promise<ProcessedMedia> {
    if (mediaKindOfContentType(input.declaredType) !== input.rowKind) {
      throw new MediaProcessingError('UNSUPPORTED_TYPE', 'type.kind');
    }
    if (input.bytes.length > maxBytesOfContentType(input.declaredType)) {
      throw new MediaProcessingError('TOO_LARGE', 'size');
    }
    const sniffed = sniffContentType(input.bytes.subarray(0, SNIFF_BYTES));
    if (sniffed === null || !typeAgrees(sniffed, input.declaredType)) {
      throw new MediaProcessingError('UNSUPPORTED_TYPE', 'type.sniff');
    }
    if (routeOf(sniffed, false) === 'video') return this.video(input.bytes, 'mov');

    const facts = await this.images.facts(input.bytes);
    if (facts.format !== SHARP_FORMAT[sniffed]) {
      throw new MediaProcessingError('CORRUPT_FILE', 'image.format');
    }
    if (routeOf(sniffed, facts.animated) === 'animated-gif') return this.video(input.bytes, 'gif');

    const plan = planImage(facts, { repdb: input.repdb });
    const variants = await this.images.stillImage(input.bytes, plan, facts);
    return { kind: 'IMAGE', durationSec: null, variants };
  }

  private async video(bytes: Buffer, format: 'mov' | 'gif'): Promise<ProcessedMedia> {
    const converted = await this.videos.convert(bytes, format);
    return {
      kind: 'VIDEO',
      durationSec: converted.durationSec,
      variants: { video: converted.video, poster: converted.poster },
    };
  }
}
