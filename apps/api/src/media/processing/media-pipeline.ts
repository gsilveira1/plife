import { Inject, Injectable } from '@nestjs/common';
import { MEDIA_LIMITS } from '@personallife/contracts';
import { APP_CONFIG } from '../../config/app-config';
import type { AppConfig } from '../../config/app-config';
import type { FfmpegBinary } from './ffmpeg-binary';
import { loadFfmpegStatic, resolveFfmpeg } from './ffmpeg-binary';
import { ImageProcessor } from './image-processor';
import type { MediaPipelinePort, ProcessInput, ProcessedMedia } from './media-processor';
import { MediaProcessor } from './media-processor';
import { VideoProcessor } from './video-processor';

/**
 * The processing pipeline of the worker. `init()` resolves and checks the ffmpeg binary; the worker calls
 * it at start and stops when it throws (fail loudly). `process()` before `init()` is a programming error.
 */
@Injectable()
export class MediaPipeline implements MediaPipelinePort {
  private processor: MediaProcessor | undefined;
  private resolved: FfmpegBinary | undefined;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get ffmpeg(): FfmpegBinary | undefined {
    return this.resolved;
  }

  async init(): Promise<FfmpegBinary> {
    const binary = await resolveFfmpeg({
      ffmpegPath: this.config.FFMPEG_PATH,
      isProduction: this.config.isProduction,
      loadStatic: loadFfmpegStatic,
    });
    const timeoutSeconds = this.config.MEDIA_PROCESS_TIMEOUT_SECONDS;
    const images = new ImageProcessor(timeoutSeconds);
    const videos = new VideoProcessor({
      ffmpegPath: binary.path,
      limits: {
        timeoutMs: timeoutSeconds * 1000,
        memoryLimitMb: this.config.MEDIA_FFMPEG_MEMORY_MB,
      },
      maxDurationSec: MEDIA_LIMITS.video.maxDurationSec,
      images,
    });
    this.processor = new MediaProcessor(images, videos);
    this.resolved = binary;
    return binary;
  }

  process(input: ProcessInput): Promise<ProcessedMedia> {
    if (!this.processor) {
      return Promise.reject(new Error('MediaPipeline.init() must run before process()'));
    }
    return this.processor.process(input);
  }
}
