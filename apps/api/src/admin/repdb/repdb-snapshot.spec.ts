import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { REPDB_BASE_URL } from '@personallife/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RepdbCacheError, RepdbFetchError, RepdbSnapshot } from './repdb-snapshot';

const IMAGE = 'images/flat/crunches-start.webp';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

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

  it('R-S7: creates the cache directory with mode 0700 and records the SHA-256 of each download', async () => {
    const cacheDir = path.join(dir, 'new', 'cache');
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('webp'));
    const snapshot = new RepdbSnapshot({ cacheDir, fetchImpl });
    await snapshot.read(IMAGE);
    expect((await stat(cacheDir)).mode & 0o777).toBe(0o700);
    const manifest = JSON.parse(await readFile(path.join(cacheDir, 'manifest.json'), 'utf8'));
    expect(manifest.files).toEqual({ [IMAGE]: sha256('webp') });
  });

  it('R-S7: tightens the mode of an own cache directory that other users can read', async () => {
    await chmod(dir, 0o755);
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('webp'));
    await new RepdbSnapshot({ cacheDir: dir, fetchImpl }).read(IMAGE);
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
  });

  it('R-S7: refuses a cache directory that is a symbolic link, before any download', async () => {
    const target = path.join(dir, 'target');
    await mkdir(target, { mode: 0o700 });
    const link = path.join(dir, 'link');
    await symlink(target, link);
    const fetchImpl = vi.fn<typeof fetch>();
    const error = await new RepdbSnapshot({ cacheDir: link, fetchImpl })
      .read(IMAGE)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RepdbCacheError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('R-S7: downloads again a cached file that does not match the manifest, and logs it', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => new Response('webp'));
    const warn = vi.fn();
    const snapshot = new RepdbSnapshot({ cacheDir: dir, fetchImpl, logger: { warn } });
    await snapshot.read(IMAGE);
    // A different local process changes the cached image.
    await writeFile(path.join(dir, IMAGE), 'altered');
    const fresh = new RepdbSnapshot({ cacheDir: dir, fetchImpl, logger: { warn } });
    expect((await fresh.read(IMAGE)).toString()).toBe('webp');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ filePath: IMAGE }),
      'repdb snapshot: the cached file does not match the manifest, download again',
    );
    expect((await readFile(path.join(dir, IMAGE))).toString()).toBe('webp');
  });

  it('R-S7: downloads again a cached file that is not in the manifest', async () => {
    await mkdir(path.join(dir, 'images', 'flat'), { recursive: true });
    await writeFile(path.join(dir, IMAGE), 'planted');
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('webp'));
    const snapshot = new RepdbSnapshot({ cacheDir: dir, fetchImpl, logger: { warn: vi.fn() } });
    expect((await snapshot.read(IMAGE)).toString()).toBe('webp');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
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
