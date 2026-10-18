import { describe, expect, it } from 'vitest';
import { runProcess, withMemoryLimit } from './run-process';

describe('withMemoryLimit', () => {
  it('sets ulimit -v in a shell and passes the binary and the arguments as positional parameters', () => {
    const command = withMemoryLimit('/usr/bin/ffmpeg', ['-i', 'a b; rm -rf /'], 1024, 'linux');
    expect(command.file).toBe('/bin/sh');
    expect(command.args[0]).toBe('-c');
    expect(command.args[1]).toBe('ulimit -v 1048576 && exec "$0" "$@"');
    expect(command.args.slice(2)).toEqual(['/usr/bin/ffmpeg', '-i', 'a b; rm -rf /']);
  });

  it('runs the binary directly with no limit (0) and on Windows', () => {
    expect(withMemoryLimit('ffmpeg', ['-version'], 0, 'linux')).toEqual({
      file: 'ffmpeg',
      args: ['-version'],
    });
    expect(withMemoryLimit('ffmpeg.exe', ['-version'], 512, 'win32').file).toBe('ffmpeg.exe');
  });
});

describe.skipIf(process.platform === 'win32')('runProcess', () => {
  it('returns the exit code and the end of stderr', async () => {
    const result = await runProcess(
      process.execPath,
      ['-e', 'console.error("probe"); process.exit(3)'],
      {
        timeoutMs: 10_000,
        memoryLimitMb: 0,
      },
    );
    expect(result).toMatchObject({ code: 3, timedOut: false, stdout: '' });
    expect(result.stderr).toContain('probe');
  });

  it('kills a process that runs longer than the time-out', async () => {
    const result = await runProcess(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
      timeoutMs: 200,
      memoryLimitMb: 0,
    });
    expect(result.timedOut).toBe(true);
    expect(result.signal).toBe('SIGKILL');
  });

  it('stops a process that needs more memory than the limit', async () => {
    const script = 'const a = []; for (;;) a.push(Buffer.alloc(16 * 1024 * 1024, 1));';
    const result = await runProcess(process.execPath, ['-e', script], {
      timeoutMs: 20_000,
      memoryLimitMb: 256,
    });
    expect(result.timedOut).toBe(false);
    expect(result.code === 0 && result.signal === null).toBe(false);
  });

  it('rejects when the binary does not exist', async () => {
    await expect(
      runProcess('/nonexistent/ffmpeg', ['-version'], { timeoutMs: 1000, memoryLimitMb: 0 }),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
