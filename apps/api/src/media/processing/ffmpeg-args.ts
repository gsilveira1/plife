/**
 * The arguments of the ffmpeg steps (section 15.3): MP4 H.264, 720p at most, about 1.5 Mbit/s, no audio,
 * `faststart`, yuv420p, and a poster from the first frame. The functions are pure, so the unit tests check
 * each argument. The process runner passes the arguments without a shell.
 */

/** 720p at most: the long side is 1280 px or less and the short side 720 px or less. */
export const VIDEO_MAX_LONG_SIDE = 1280;
export const VIDEO_MAX_SHORT_SIDE = 720;
export const VIDEO_BITRATE_KBPS = 1500;
export const VIDEO_MAX_FPS = 30;
/** Decoder and encoder threads. Each thread adds memory, and the worker has a memory limit (section 15.7). */
export const FFMPEG_THREADS = 2;

/** The demuxer of each input. A forced demuxer stops ffmpeg from a probe into other formats (playlists). */
export type FfmpegInputFormat = 'mov' | 'gif';

/**
 * Options before `-i` for an untrusted input: only the local file protocol, a forced demuxer, and a
 * limited number of decoder threads.
 */
function inputOptions(format: FfmpegInputFormat): string[] {
  return ['-protocol_whitelist', 'file', '-f', format, '-threads', String(FFMPEG_THREADS)];
}

const COMMON = ['-hide_banner', '-nostdin', '-nostats', '-loglevel', 'info'];

/** Reads the container and the streams. ffmpeg exits with code 1 (no output file); the probe reads stderr. */
export function probeArgs(input: string, format: FfmpegInputFormat): string[] {
  return [...COMMON, ...inputOptions(format), '-i', input];
}

/**
 * The scale filter: fit inside 1280x720 (landscape) or 720x1280 (portrait), never enlarge, and keep even
 * sides (yuv420p needs them). ffmpeg applies the rotation of the phone before the filter (autorotate).
 */
export function scaleFilter(): string {
  const long = VIDEO_MAX_LONG_SIDE;
  const short = VIDEO_MAX_SHORT_SIDE;
  const width = `'if(gte(iw,ih),min(${long},iw),min(${short},iw))'`;
  const height = `'if(gte(iw,ih),min(${short},ih),min(${long},ih))'`;
  return `scale=w=${width}:h=${height}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
}

export interface TranscodeOptions {
  /** The maximum duration (RN40). The probe refuses a longer file first; `-t` is a second barrier. */
  maxDurationSec: number;
}

/** MP4 H.264 for any phone: no audio, no subtitles, no metadata, `faststart` for the progressive download. */
export function transcodeArgs(
  input: string,
  format: FfmpegInputFormat,
  output: string,
  options: TranscodeOptions,
): string[] {
  const bitrate = `${VIDEO_BITRATE_KBPS}k`;
  return [
    ...COMMON,
    '-y',
    ...inputOptions(format),
    '-i',
    input,
    '-map',
    '0:v:0',
    '-an',
    '-sn',
    '-dn',
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-t',
    String(options.maxDurationSec),
    '-vf',
    scaleFilter(),
    '-fpsmax',
    String(VIDEO_MAX_FPS),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-profile:v',
    'high',
    '-level:v',
    '4.0',
    '-pix_fmt',
    'yuv420p',
    '-b:v',
    bitrate,
    '-maxrate',
    bitrate,
    '-bufsize',
    `${VIDEO_BITRATE_KBPS * 2}k`,
    '-threads',
    String(FFMPEG_THREADS),
    '-filter_threads',
    '1',
    '-movflags',
    '+faststart',
    '-f',
    'mp4',
    output,
  ];
}

/** The first frame of the converted MP4 as a PNG. sharp then converts it to WebP and gives its size. */
export function posterArgs(input: string, output: string): string[] {
  return [
    ...COMMON,
    '-y',
    ...inputOptions('mov'),
    '-i',
    input,
    '-map',
    '0:v:0',
    '-frames:v',
    '1',
    '-an',
    '-f',
    'image2',
    '-c:v',
    'png',
    output,
  ];
}

export interface ProbeResult {
  /** Seconds, or null when the container gives no duration. */
  durationSec: number | null;
  /** The codec of the first video stream (for example `h264`, `hevc`, `gif`), or null. */
  videoCodec: string | null;
  width: number | null;
  height: number | null;
  /** ffmpeg could not read the container. */
  invalidData: boolean;
}

const DURATION = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/;
const VIDEO_STREAM = /Stream #\d+:\d+[^:]*: Video: ([A-Za-z0-9_]+)[^\n]*?\b(\d{1,5})x(\d{1,5})\b/;
const INVALID =
  /Invalid data found when processing input|moov atom not found|could not find codec parameters/i;

/** Reads the duration and the first video stream from the stderr of `probeArgs`. */
export function parseProbe(stderr: string): ProbeResult {
  const duration = DURATION.exec(stderr);
  const stream = VIDEO_STREAM.exec(stderr);
  const durationSec = duration
    ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3])
    : null;
  return {
    durationSec,
    videoCodec: stream ? stream[1]! : null,
    width: stream ? Number(stream[2]) : null,
    height: stream ? Number(stream[3]) : null,
    invalidData: INVALID.test(stderr),
  };
}

/** The `durationSec` value of the row: whole seconds, at least 1 for a video. */
export function roundDuration(seconds: number): number {
  return Math.max(1, Math.round(seconds));
}
