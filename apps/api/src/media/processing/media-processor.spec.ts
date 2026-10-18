import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { ImageProcessor } from './image-processor';
import type { EncodedVariant } from './image-processor';
import { MediaProcessingError } from './media-errors';
import { MediaProcessor } from './media-processor';
import type { ProcessInput } from './media-processor';
import type { ConvertedVideo, VideoProcessor } from './video-processor';

const VARIANT: EncodedVariant = { body: Buffer.from('x'), width: 2, height: 2 };
const CONVERTED: ConvertedVideo = { video: VARIANT, poster: VARIANT, durationSec: 3 };

function processor(): { processor: MediaProcessor; convert: ReturnType<typeof vi.fn> } {
  const convert = vi.fn().mockResolvedValue(CONVERTED);
  const videos = { convert } as unknown as VideoProcessor;
  return { processor: new MediaProcessor(new ImageProcessor(30), videos), convert };
}

function image(width: number, height: number, format: 'jpeg' | 'png' | 'webp'): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#3366cc' } })
    .toFormat(format)
    .toBuffer();
}

async function rejectionOf(promise: Promise<unknown>): Promise<MediaProcessingError> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(MediaProcessingError);
  return error as MediaProcessingError;
}

const MP4_HEADER = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from('ftypisom', 'latin1'),
  Buffer.alloc(64),
]);

describe('MediaProcessor: content checks', () => {
  it('refuses a declared type of the other kind (an image type on a VIDEO row)', async () => {
    const input: ProcessInput = {
      bytes: await image(10, 10, 'png'),
      declaredType: 'image/png',
      rowKind: 'VIDEO',
      repdb: false,
    };
    expect((await rejectionOf(processor().processor.process(input))).reason).toBe(
      'UNSUPPORTED_TYPE',
    );
  });

  it('refuses a file whose bytes are not the declared type (a PNG declared as JPEG)', async () => {
    const input: ProcessInput = {
      bytes: await image(10, 10, 'png'),
      declaredType: 'image/jpeg',
      rowKind: 'IMAGE',
      repdb: false,
    };
    const error = await rejectionOf(processor().processor.process(input));
    expect([error.reason, error.step]).toEqual(['UNSUPPORTED_TYPE', 'type.sniff']);
  });

  it('refuses a text file declared as a video', async () => {
    const input: ProcessInput = {
      bytes: Buffer.from('#EXTM3U\nhttp://169.254.169.254/latest\n'),
      declaredType: 'video/mp4',
      rowKind: 'VIDEO',
      repdb: false,
    };
    expect((await rejectionOf(processor().processor.process(input))).reason).toBe(
      'UNSUPPORTED_TYPE',
    );
  });

  it('refuses an image larger than the RN40 limit before any decode', async () => {
    const bytes = Buffer.concat([await image(10, 10, 'png'), Buffer.alloc(10 * 1024 * 1024)]);
    const input: ProcessInput = {
      bytes,
      declaredType: 'image/png',
      rowKind: 'IMAGE',
      repdb: false,
    };
    expect((await rejectionOf(processor().processor.process(input))).reason).toBe('TOO_LARGE');
  });

  it('gives CORRUPT_FILE for an image with a valid signature and broken data', async () => {
    const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
    const input: ProcessInput = {
      bytes,
      declaredType: 'image/jpeg',
      rowKind: 'IMAGE',
      repdb: false,
    };
    expect((await rejectionOf(processor().processor.process(input))).reason).toBe('CORRUPT_FILE');
  });
});

describe('MediaProcessor: routes', () => {
  it('sends a video to ffmpeg and returns the video and the poster', async () => {
    const { processor: subject, convert } = processor();
    const result = await subject.process({
      bytes: MP4_HEADER,
      declaredType: 'video/quicktime',
      rowKind: 'VIDEO',
      repdb: false,
    });
    expect(convert).toHaveBeenCalledWith(MP4_HEADER, 'mov');
    expect(result).toEqual({
      kind: 'VIDEO',
      durationSec: 3,
      variants: { video: VARIANT, poster: VARIANT },
    });
  });

  it('makes a WebP thumbnail and full image from a JPEG, and never enlarges a small image', async () => {
    const { processor: subject, convert } = processor();
    const result = await subject.process({
      bytes: await image(200, 100, 'jpeg'),
      declaredType: 'image/jpeg',
      rowKind: 'IMAGE',
      repdb: false,
    });
    expect(convert).not.toHaveBeenCalled();
    expect(result.kind).toBe('IMAGE');
    expect(result.durationSec).toBeNull();
    expect(Object.keys(result.variants).sort()).toEqual(['full', 'thumb']);
    for (const variant of [result.variants.thumb!, result.variants.full!]) {
      expect([variant.width, variant.height]).toEqual([200, 100]);
      expect((await sharp(variant.body).metadata()).format).toBe('webp');
    }
  });

  it('scales a large image to 320 px and 960 px on the longest side', async () => {
    const result = await processor().processor.process({
      bytes: await image(2000, 1000, 'png'),
      declaredType: 'image/png',
      rowKind: 'IMAGE',
      repdb: false,
    });
    expect([result.variants.thumb!.width, result.variants.thumb!.height]).toEqual([320, 160]);
    expect([result.variants.full!.width, result.variants.full!.height]).toEqual([960, 480]);
  });

  it('copies a clean RepDB WebP original as the full image and makes only the thumbnail', async () => {
    const original = await image(512, 512, 'webp');
    const result = await processor().processor.process({
      bytes: original,
      declaredType: 'image/webp',
      rowKind: 'IMAGE',
      repdb: true,
    });
    expect(result.variants.full!.body.equals(original)).toBe(true);
    expect([result.variants.full!.width, result.variants.thumb!.width]).toEqual([512, 320]);
  });
});
