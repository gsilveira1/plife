import { describe, expect, it } from 'vitest';
import {
  FfmpegUnavailableError,
  checkFfmpeg,
  ffmpegCandidates,
  loadFfmpegStatic,
  resolveFfmpeg,
} from './ffmpeg-binary';
import type { RunBinary } from './ffmpeg-binary';
import type { ProcessResult } from './run-process';

const STATIC = '/repo/node_modules/ffmpeg-static/ffmpeg';

describe('ffmpegCandidates', () => {
  it('uses only FFMPEG_PATH when it is set', () => {
    expect(
      ffmpegCandidates({
        ffmpegPath: '/opt/ffmpeg',
        isProduction: false,
        loadStatic: () => STATIC,
      }),
    ).toEqual([{ path: '/opt/ffmpeg', source: 'FFMPEG_PATH' }]);
  });

  it('uses ffmpeg-static outside production, then ffmpeg on the PATH', () => {
    expect(ffmpegCandidates({ isProduction: false, loadStatic: () => STATIC })).toEqual([
      { path: STATIC, source: 'ffmpeg-static' },
      { path: 'ffmpeg', source: 'PATH' },
    ]);
    expect(ffmpegCandidates({ isProduction: false, loadStatic: () => null })).toEqual([
      { path: 'ffmpeg', source: 'PATH' },
    ]);
  });

  it('never loads ffmpeg-static in production', () => {
    let loaded = false;
    const candidates = ffmpegCandidates({
      isProduction: true,
      loadStatic: () => {
        loaded = true;
        return STATIC;
      },
    });
    expect(candidates).toEqual([{ path: 'ffmpeg', source: 'PATH' }]);
    expect(loaded).toBe(false);
  });
});

describe('resolveFfmpeg', () => {
  it('returns the first candidate that works', async () => {
    const binary = await resolveFfmpeg({ isProduction: false, loadStatic: () => STATIC }, (path) =>
      Promise.resolve(path === 'ffmpeg' ? { version: 'ffmpeg version 7' } : { problem: 'ENOENT' }),
    );
    expect(binary).toEqual({ path: 'ffmpeg', source: 'PATH', version: 'ffmpeg version 7' });
  });

  it('fails loudly with the list of the tries when no binary works', async () => {
    const attempt = resolveFfmpeg({ isProduction: false, loadStatic: () => STATIC }, () =>
      Promise.resolve({ problem: 'ENOENT' }),
    );
    await expect(attempt).rejects.toBeInstanceOf(FfmpegUnavailableError);
    await expect(attempt).rejects.toThrow(/ffmpeg-static \(ENOENT\); PATH \(ENOENT\)/);
  });

  it('does not fall back to a different binary when FFMPEG_PATH does not work', async () => {
    const checked: string[] = [];
    await expect(
      resolveFfmpeg(
        { ffmpegPath: '/bad/ffmpeg', isProduction: false, loadStatic: () => STATIC },
        (path) => {
          checked.push(path);
          return Promise.resolve({ problem: 'ENOENT' });
        },
      ),
    ).rejects.toThrow(/FFMPEG_PATH/);
    expect(checked).toEqual(['/bad/ffmpeg']);
  });
});

function result(stdout: string, code = 0): ProcessResult {
  return { code, signal: null, stdout, stderr: '', timedOut: false };
}

function fakeRun(outputs: Record<string, ProcessResult>): RunBinary {
  return (_binary, args) => Promise.resolve(outputs[args[1]!] ?? result('', 1));
}

const VERSION = result(
  'ffmpeg version 7.0.2-static https://johnvansickle.com/ffmpeg/\nbuilt with gcc 8',
);
const ENCODERS = result(' V....D libx264              libx264 H.264 / AVC\n');
const DECODERS = result(' VFS..D hevc  HEVC\n VFS..D h264  H.264\n V....D gif   GIF\n');

describe('checkFfmpeg', () => {
  it('accepts a binary with the H.264 encoder and the HEVC, H.264, and GIF decoders', async () => {
    const run = fakeRun({ '-version': VERSION, '-encoders': ENCODERS, '-decoders': DECODERS });
    expect(await checkFfmpeg('ffmpeg', run)).toEqual({
      version: 'ffmpeg version 7.0.2-static https://johnvansickle.com/ffmpeg/',
    });
  });

  it('refuses a binary with no libx264 or no HEVC decoder', async () => {
    const noX264 = fakeRun({ '-version': VERSION, '-encoders': result(''), '-decoders': DECODERS });
    expect(await checkFfmpeg('ffmpeg', noX264)).toEqual({ problem: 'no libx264 encoder' });
    const noHevc = fakeRun({
      '-version': VERSION,
      '-encoders': ENCODERS,
      '-decoders': result(' VFS..D h264  H.264\n V....D gif   GIF\n'),
    });
    expect(await checkFfmpeg('ffmpeg', noHevc)).toEqual({ problem: 'no hevc decoder' });
  });

  it('refuses a binary that is not ffmpeg or does not start', async () => {
    expect(await checkFfmpeg('x', fakeRun({ '-version': result('hello') }))).toEqual({
      problem: 'not ffmpeg (exit code 0)',
    });
    const enoent: RunBinary = () =>
      Promise.reject(Object.assign(new Error('spawn x ENOENT'), { code: 'ENOENT' }));
    expect(await checkFfmpeg('x', enoent)).toEqual({ problem: 'ENOENT' });
  });

  it('accepts the ffmpeg-static binary of the dev dependency (real binary)', async () => {
    const staticPath = loadFfmpegStatic();
    expect(staticPath).toEqual(expect.any(String));
    expect(await checkFfmpeg(staticPath!)).toMatchObject({
      version: expect.stringMatching(/^ffmpeg version/),
    });
  });
});
