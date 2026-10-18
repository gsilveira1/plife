import { describe, expect, it } from 'vitest';
import {
  parseProbe,
  posterArgs,
  probeArgs,
  roundDuration,
  scaleFilter,
  transcodeArgs,
} from './ffmpeg-args';

function valueAfter(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

describe('transcodeArgs', () => {
  const args = transcodeArgs('/tmp/job/input.mov', 'mov', '/tmp/job/video.mp4', {
    maxDurationSec: 60,
  });

  it('makes MP4 H.264 yuv420p at about 1.5 Mbit/s with faststart', () => {
    expect(valueAfter(args, '-c:v')).toBe('libx264');
    expect(valueAfter(args, '-pix_fmt')).toBe('yuv420p');
    expect(valueAfter(args, '-b:v')).toBe('1500k');
    expect(valueAfter(args, '-maxrate')).toBe('1500k');
    expect(valueAfter(args, '-movflags')).toBe('+faststart');
    expect(valueAfter(args, '-f')).toBe('mov');
    expect(args.at(-3)).toBe('-f');
    expect(args.at(-2)).toBe('mp4');
    expect(args.at(-1)).toBe('/tmp/job/video.mp4');
  });

  it('removes the audio, the subtitles, the data streams, and the metadata', () => {
    expect(args).toContain('-an');
    expect(args).toContain('-sn');
    expect(args).toContain('-dn');
    expect(valueAfter(args, '-map_metadata')).toBe('-1');
    expect(valueAfter(args, '-map')).toBe('0:v:0');
  });

  it('limits the duration, the frame rate, and the threads', () => {
    expect(valueAfter(args, '-t')).toBe('60');
    expect(valueAfter(args, '-fpsmax')).toBe('30');
    expect(args.filter((arg) => arg === '-threads')).toHaveLength(2);
    expect(valueAfter(args, '-filter_threads')).toBe('1');
  });

  it('reads the untrusted input only from a local file with a forced demuxer', () => {
    const input = args.indexOf('-i');
    const before = args.slice(0, input);
    expect(valueAfter(before, '-protocol_whitelist')).toBe('file');
    expect(valueAfter(before, '-f')).toBe('mov');
    expect(args[input + 1]).toBe('/tmp/job/input.mov');
    expect(args).toContain('-nostdin');
  });

  it('uses the gif demuxer for an animated GIF', () => {
    const gif = transcodeArgs('/tmp/job/input.gif', 'gif', '/tmp/job/video.mp4', {
      maxDurationSec: 60,
    });
    expect(valueAfter(gif, '-f')).toBe('gif');
  });
});

describe('scaleFilter', () => {
  it('fits inside 720p for landscape and portrait, never enlarges, and keeps even sides', () => {
    const filter = scaleFilter();
    expect(filter).toContain("w='if(gte(iw,ih),min(1280,iw),min(720,iw))'");
    expect(filter).toContain("h='if(gte(iw,ih),min(720,ih),min(1280,ih))'");
    expect(filter).toContain('force_original_aspect_ratio=decrease');
    expect(filter).toContain('force_divisible_by=2');
  });
});

describe('probeArgs and posterArgs', () => {
  it('probes with no output file', () => {
    const args = probeArgs('/tmp/job/input.mp4', 'mov');
    expect(args.at(-2)).toBe('-i');
    expect(args.at(-1)).toBe('/tmp/job/input.mp4');
  });

  it('takes one frame of the converted video as a PNG', () => {
    const args = posterArgs('/tmp/job/video.mp4', '/tmp/job/poster.png');
    expect(valueAfter(args, '-frames:v')).toBe('1');
    expect(valueAfter(args, '-c:v')).toBe('png');
    expect(args.at(-1)).toBe('/tmp/job/poster.png');
  });
});

describe('parseProbe', () => {
  it('reads the duration and the first video stream of an iPhone HEVC file', () => {
    const stderr = [
      "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from '/tmp/job/input.mov':",
      '  Duration: 00:00:12.53, start: 0.000000, bitrate: 8027 kb/s',
      '  Stream #0:0[0x1](und): Video: hevc (Main) (hvc1 / 0x31637668), yuv420p(tv, bt709), 1920x1080, 7900 kb/s, 29.97 fps (default)',
      '  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, stereo, fltp, 125 kb/s (default)',
      'At least one output file must be specified',
    ].join('\n');
    expect(parseProbe(stderr)).toEqual({
      durationSec: 12.53,
      videoCodec: 'hevc',
      width: 1920,
      height: 1080,
      invalidData: false,
    });
  });

  it('reads a duration of more than one minute', () => {
    expect(parseProbe('  Duration: 00:01:02.40, start: 0.0').durationSec).toBeCloseTo(62.4);
  });

  it('reads an animated GIF', () => {
    const stderr =
      "Input #0, gif, from 'input.gif':\n  Duration: 00:00:01.50, start: 0.000000, bitrate: 9 kb/s\n  Stream #0:0: Video: gif, bgra, 64x48, 10 fps, 10 tbr, 100 tbn";
    expect(parseProbe(stderr)).toMatchObject({ durationSec: 1.5, videoCodec: 'gif', width: 64 });
  });

  it('flags a file that ffmpeg cannot read, and a file with no duration', () => {
    const bad = parseProbe('/tmp/job/input.mp4: Invalid data found when processing input');
    expect(bad).toMatchObject({ invalidData: true, durationSec: null, videoCodec: null });
    expect(parseProbe('  Duration: N/A, bitrate: N/A').durationSec).toBeNull();
  });
});

describe('roundDuration', () => {
  it('rounds to whole seconds, with 1 second at least', () => {
    expect(roundDuration(12.53)).toBe(13);
    expect(roundDuration(0.2)).toBe(1);
    expect(roundDuration(60.4)).toBe(60);
  });
});
