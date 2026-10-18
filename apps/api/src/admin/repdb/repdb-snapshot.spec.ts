import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { REPDB_BASE_URL } from '@personallife/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RepdbFetchError, RepdbSnapshot } from './repdb-snapshot';

const IMAGE = 'images/flat/crunches-start.webp';

describe('RepdbSnapshot', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'repdb-snapshot-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it.each(['../secret', 'images/flat/../../x.webp', 'premium-samples/a.webp', 'images/a.png'])(
    'refuses the path %s before any read',
    async (filePath) => {
      const fetchImpl = vi.fn<typeof fetch>();
      const snapshot = new RepdbSnapshot({ cacheDir: dir, fetchImpl });
      await expect(snapshot.read(filePath)).rejects.toBeInstanceOf(RepdbFetchError);
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it('reads the source directory and never downloads', async () => {
    await mkdir(path.join(dir, 'images', 'flat'), { recursive: true });
    await writeFile(path.join(dir, IMAGE), 'bytes');
    const fetchImpl = vi.fn<typeof fetch>();
    const snapshot = new RepdbSnapshot({ sourceDir: dir, cacheDir: dir, fetchImpl });
    expect((await snapshot.read(IMAGE)).toString()).toBe('bytes');
    await expect(snapshot.read('images/flat/missing.webp')).rejects.toMatchObject({
      status: null,
      filePath: 'images/flat/missing.webp',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('downloads the file of the pinned commit once and then reads the cache', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('webp'));
    const snapshot = new RepdbSnapshot({ cacheDir: dir, fetchImpl });
    expect((await snapshot.read(IMAGE)).toString()).toBe('webp');
    expect((await snapshot.read(IMAGE)).toString()).toBe('webp');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]![0]).toBe(`${REPDB_BASE_URL}/${IMAGE}`);
    expect((await readFile(path.join(dir, IMAGE))).toString()).toBe('webp');
  });

  it('gives the HTTP status of a failed download and caches nothing', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 404 }));
    const snapshot = new RepdbSnapshot({ cacheDir: dir, fetchImpl });
    const error = await snapshot.read(IMAGE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RepdbFetchError);
    expect(error).toMatchObject({ status: 404, filePath: IMAGE });
    await expect(readFile(path.join(dir, IMAGE))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('R-A6: wraps a time-out of the body read in RepdbFetchError and caches nothing', async () => {
    const response = new Response('webp');
    vi.spyOn(response, 'arrayBuffer').mockRejectedValue(
      new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
    );
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response);
    const snapshot = new RepdbSnapshot({ cacheDir: dir, fetchImpl });
    const error = await snapshot.read(IMAGE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RepdbFetchError);
    expect(error).toMatchObject({ status: 200, filePath: IMAGE });
    await expect(readFile(path.join(dir, IMAGE))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.skipIf(process.getuid?.() === 0)(
    'R-A6: wraps a failed cache write in RepdbFetchError',
    async () => {
      // A read-only cache directory: the read finds no file, the write fails with EACCES.
      await chmod(dir, 0o500);
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('webp'));
      const snapshot = new RepdbSnapshot({ cacheDir: dir, fetchImpl });
      const error = await snapshot.read(IMAGE).catch((e: unknown) => e);
      await chmod(dir, 0o700);
      expect(error).toBeInstanceOf(RepdbFetchError);
      expect(error).toMatchObject({ filePath: IMAGE, status: null });
      expect((error as Error).message).toMatch(/^Cache write failed/);
    },
  );

  it('R-A6: wraps a cache read error that is not a missing file in RepdbFetchError', async () => {
    // A file where the cache needs a directory: the read fails with ENOTDIR.
    await writeFile(path.join(dir, 'images'), 'not a directory');
    const fetchImpl = vi.fn<typeof fetch>();
    const snapshot = new RepdbSnapshot({ cacheDir: dir, fetchImpl });
    const error = await snapshot.read(IMAGE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RepdbFetchError);
    expect((error as Error).message).toMatch(/^Cache read failed/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('wraps a network error with a null status', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'));
    const snapshot = new RepdbSnapshot({ cacheDir: dir, fetchImpl });
    await expect(snapshot.read(IMAGE)).rejects.toMatchObject({ status: null });
  });
});
