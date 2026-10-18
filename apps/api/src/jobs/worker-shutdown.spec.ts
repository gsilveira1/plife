import { describe, expect, it, vi } from 'vitest';
import type { ShutdownDeps } from './worker-shutdown';
import { createShutdown } from './worker-shutdown';

function deps(overrides: Partial<ShutdownDeps> = {}) {
  const calls: string[] = [];
  const base: ShutdownDeps = {
    close: vi.fn(async () => void calls.push('close')),
    flushTelemetry: vi.fn(async () => void calls.push('flush')),
    exit: vi.fn((code: number) => void calls.push(`exit:${code}`)),
    countError: vi.fn((phase: string) => void calls.push(`count:${phase}`)),
    logger: { info: vi.fn(), fatal: vi.fn() },
  };
  return { calls, deps: { ...base, ...overrides } };
}

describe('createShutdown (R-A17)', () => {
  it('closes the context, flushes the telemetry, and exits with code 0', async () => {
    const { calls, deps: d } = deps();
    await createShutdown(d)('SIGTERM');
    expect(calls).toEqual(['close', 'flush', 'exit:0']);
  });

  it('runs one time for two signals', async () => {
    const { deps: d } = deps();
    const shutdown = createShutdown(d);
    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);
    expect(d.close).toHaveBeenCalledTimes(1);
  });

  it('logs, counts, flushes the telemetry, and exits with code 1 when the close rejects', async () => {
    const failure = Object.assign(new Error('pool closed'), { code: 'P1017' });
    const { calls, deps: d } = deps({
      close: vi.fn(async () => {
        throw failure;
      }),
    });
    await expect(createShutdown(d)('SIGTERM')).resolves.toBeUndefined();
    expect(calls).toEqual(['count:shutdown', 'flush', 'exit:1']);
    expect(d.logger.fatal).toHaveBeenCalledWith(
      expect.objectContaining({ signal: 'SIGTERM', errorName: 'Error', errorCodes: ['P1017'] }),
      'media worker shutdown failed',
    );
  });

  it('exits with code 1 when the telemetry flush rejects', async () => {
    const { calls, deps: d } = deps({
      flushTelemetry: vi.fn(async () => {
        throw new Error('exporter down');
      }),
    });
    await createShutdown(d)('SIGINT');
    expect(calls).toEqual(['close', 'exit:1']);
    expect(d.logger.fatal).toHaveBeenCalledWith(
      expect.objectContaining({ errorName: 'Error' }),
      'telemetry flush failed at the worker shutdown',
    );
  });
});
