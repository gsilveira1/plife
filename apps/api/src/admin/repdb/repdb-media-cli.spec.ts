import { describe, expect, it, vi } from 'vitest';
import { RepdbLicenseError } from './repdb-license';
import { runRepdbMediaCli } from './repdb-media-cli';
import type { RepdbMediaCliDeps } from './repdb-media-cli';
import type { RepdbMediaReport } from './repdb-media-import';

function report(overrides: Partial<RepdbMediaReport> = {}): RepdbMediaReport {
  return {
    license: { commit: 'c', sha256: 's' },
    exercises: 2,
    created: 1,
    skipped: 0,
    skippedOtherMedia: 0,
    notInDataset: 0,
    withoutImages: 0,
    invalidPaths: 0,
    premiumSkipped: 0,
    failedExercises: 0,
    failures: [],
    enqueued: 1,
    alreadyQueued: 0,
    leftForSweep: 0,
    enqueueFailed: false,
    ...overrides,
  };
}

function deps(run: () => Promise<RepdbMediaReport>) {
  const order: string[] = [];
  const out: RepdbMediaCliDeps & { printed: string[] } = {
    printed: [],
    run: vi.fn(async () => {
      const result = await run();
      order.push('import ended');
      return result;
    }),
    close: vi.fn(async () => {
      order.push('closed');
    }),
    print: vi.fn((line: string) => {
      out.printed.push(line);
    }),
    logger: { error: vi.fn() },
  };
  return { deps: out, order };
}

describe('runRepdbMediaCli (R-A6)', () => {
  it('prints the report, closes the connections after the import, and gives 0', async () => {
    const { deps: d, order } = deps(async () => report());
    await expect(runRepdbMediaCli(d)).resolves.toBe(0);
    expect(JSON.parse(d.printed[0]!)).toMatchObject({ created: 1, failedExercises: 0 });
    expect(order).toEqual(['import ended', 'closed']);
  });

  it('gives exit code 2 and prints the report when an exercise failed', async () => {
    const { deps: d } = deps(async () =>
      report({
        failedExercises: 1,
        failures: [
          { sourceId: 'x', path: null, status: null, reason: 'read failed: TimeoutError' },
        ],
      }),
    );
    await expect(runRepdbMediaCli(d)).resolves.toBe(2);
    expect(JSON.parse(d.printed[0]!)).toMatchObject({ failedExercises: 1 });
  });

  it('gives exit code 3 for a license failure and closes the connections', async () => {
    const { deps: d } = deps(async () => {
      throw new RepdbLicenseError('changed');
    });
    await expect(runRepdbMediaCli(d)).resolves.toBe(3);
    expect(d.close).toHaveBeenCalled();
  });

  it('prints an error report, closes the connections, and gives 1 for a different error', async () => {
    const { deps: d, order } = deps(async () => {
      throw new Error('database not reachable');
    });
    await expect(runRepdbMediaCli(d)).resolves.toBe(1);
    expect(JSON.parse(d.printed[0]!)).toEqual({
      error: { name: 'Error', message: 'database not reachable' },
    });
    expect(order).toEqual(['closed']);
  });

  it('gives exit code 1 when the close fails, after it printed the report', async () => {
    const { deps: d } = deps(async () => report());
    vi.mocked(d.close).mockRejectedValue(new Error('pool error'));
    await expect(runRepdbMediaCli(d)).resolves.toBe(1);
    expect(d.printed).toHaveLength(1);
    expect(d.logger.error).toHaveBeenCalled();
  });
});
