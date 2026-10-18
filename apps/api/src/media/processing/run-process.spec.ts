import { describe, expect, it } from 'vitest';
import { CHILD_ENV_NAMES, childEnv, runProcess, withMemoryLimit } from './run-process';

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

describe('childEnv', () => {
  it('keeps only PATH and sets the C locale', () => {
    const env = childEnv({ PATH: '/usr/bin:/bin', DATABASE_URL_ADMIN: 'x', HOME: '/root' });
    expect(env).toEqual({ PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' });
  });

  it('uses a default PATH when the parent has none', () => {
    expect(childEnv({})['PATH']).toBe('/usr/local/bin:/usr/bin:/bin');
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

  it('gives the child process no secret of the worker environment (R-S2)', async () => {
    const secrets = {
      DATABASE_URL: 'postgresql://app:secret@db/app',
      DATABASE_URL_ADMIN: 'postgresql://admin:secret@db/app',
      S3_SECRET_ACCESS_KEY: 's3-secret',
      ENCRYPTION_MASTER_KEY: 'master-key',
      JWT_PRIVATE_KEY: 'jwt-private',
    };
    const saved = Object.fromEntries(Object.keys(secrets).map((name) => [name, process.env[name]]));
    Object.assign(process.env, secrets);
    try {
      // `env` prints its environment. 0 MiB: it runs directly. 512 MiB: it runs through the `ulimit` shell.
      for (const memoryLimitMb of [0, 512]) {
        const result = await runProcess('/usr/bin/env', [], { timeoutMs: 10_000, memoryLimitMb });
        expect(result.code).toBe(0);
        const env = Object.fromEntries(
          result.stdout
            .split('\n')
            .filter((line) => line.includes('='))
            .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
        );
        for (const name of Object.keys(secrets)) expect(env).not.toHaveProperty(name);
        expect(JSON.stringify(env)).not.toMatch(/secret|master-key|jwt-private/);
        // Only the allowed names, plus the names that the POSIX shell adds itself.
        const allowed = [...CHILD_ENV_NAMES, 'PWD', 'SHLVL', '_', 'OLDPWD'];
        expect(Object.keys(env).filter((name) => !allowed.includes(name))).toEqual([]);
        expect(env['LC_ALL']).toBe('C');
      }
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });

  it('rejects when the binary does not exist', async () => {
    await expect(
      runProcess('/nonexistent/ffmpeg', ['-version'], { timeoutMs: 1000, memoryLimitMb: 0 }),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
