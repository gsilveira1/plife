import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FfmpegInputFormat, ProbeResult } from './ffmpeg-args';
import { parseProbe, posterArgs, probeArgs, roundDuration, transcodeArgs } from './ffmpeg-args';
import type { EncodedVariant, ImageProcessor } from './image-processor';
import { MediaProcessingError } from './media-errors';
import type { ProcessLimits, ProcessResult } from './run-process';
import { runProcess } from './run-process';

export interface VideoProcessorOptions {
  ffmpegPath: string;
  limits: ProcessLimits;
  /** RN40: the maximum duration of a video. */
  maxDurationSec: number;
  images: ImageProcessor;
  /** The parent of the temporary directories. Default: the temporary directory of the OS. */
  workDir?: string;
  run?: typeof runProcess;
}

export interface ConvertedVideo {
  video: EncodedVariant;
  poster: EncodedVariant;
  durationSec: number;
}

const INVALID_INPUT =
  /Invalid data found|moov atom not found|Error while decoding|could not find codec/i;

/**
 * The ffmpeg steps of one video or animated GIF: probe, convert to MP4, and take the poster. Each job has
 * its own temporary directory, removed in `finally` (also after an error or a time-out). The directory is
 * ephemeral; no persistent file is written in the container.
 */
export class VideoProcessor {
  private readonly run: typeof runProcess;

  constructor(private readonly options: VideoProcessorOptions) {
    this.run = options.run ?? runProcess;
  }

  async convert(bytes: Buffer, format: FfmpegInputFormat): Promise<ConvertedVideo> {
    const dir = await mkdtemp(path.join(this.options.workDir ?? os.tmpdir(), 'pl-media-'));
    try {
      const input = path.join(dir, format === 'gif' ? 'input.gif' : 'input.mov');
      const output = path.join(dir, 'video.mp4');
      const posterPng = path.join(dir, 'poster.png');
      await writeFile(input, bytes);
      this.checkInput(await this.probe(input, format, 'video.probe'), format);
      const transcode = transcodeArgs(input, format, output, {
        maxDurationSec: this.options.maxDurationSec,
      });
      this.checkExit(await this.ffmpeg(transcode), 'video.transcode');
      this.checkExit(await this.ffmpeg(posterArgs(output, posterPng)), 'video.poster');
      const converted = await this.probe(output, 'mov', 'video.output');
      if (converted.durationSec === null || converted.videoCodec !== 'h264') {
        throw new MediaProcessingError('PROCESSING_ERROR', 'video.output');
      }
      const poster = await this.options.images.toWebp(await readFile(posterPng), 'video.poster');
      const videoBody = await readFile(output);
      return {
        // The poster is the first frame of the converted video, so it has the size of the video.
        video: { body: videoBody, width: poster.width, height: poster.height },
        poster,
        durationSec: roundDuration(converted.durationSec),
      };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  private ffmpeg(args: string[]): Promise<ProcessResult> {
    return this.run(this.options.ffmpegPath, args, this.options.limits);
  }

  private async probe(
    input: string,
    format: FfmpegInputFormat,
    step: string,
  ): Promise<ProbeResult> {
    const result = await this.ffmpeg(probeArgs(input, format));
    if (result.timedOut) throw new MediaProcessingError('PROCESSING_ERROR', step);
    return parseProbe(result.stderr);
  }

  /** RN40 and the content check: a readable video stream, and a duration of 60 s or less. */
  private checkInput(probe: ProbeResult, format: FfmpegInputFormat): void {
    if (probe.invalidData || probe.videoCodec === null) {
      throw new MediaProcessingError('CORRUPT_FILE', 'video.probe');
    }
    // A GIF can have no container duration; `-t` limits its conversion and the output probe measures it.
    if (probe.durationSec === null) {
      if (format === 'gif') return;
      throw new MediaProcessingError('CORRUPT_FILE', 'video.probe');
    }
    if (roundDuration(probe.durationSec) > this.options.maxDurationSec) {
      throw new MediaProcessingError('TOO_LONG', 'video.probe');
    }
  }

  /** A time-out or a kill (memory limit) is a processing error; a decode error is a corrupt file. */
  private checkExit(result: ProcessResult, step: string): void {
    if (result.code === 0 && !result.timedOut) return;
    if (!result.timedOut && result.signal === null && INVALID_INPUT.test(result.stderr)) {
      throw new MediaProcessingError('CORRUPT_FILE', step);
    }
    throw new MediaProcessingError('PROCESSING_ERROR', step);
  }
}
