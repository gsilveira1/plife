import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/app-config';
import { MediaService, mediaDeleteFailureCounter } from './media.service';
import type { ObjectStoragePort } from './object-storage.port';

afterEach(() => vi.restoreAllMocks());

describe('MediaService.deleteObjects (A11)', () => {
  it('continues after a failed delete and counts each failure', async () => {
    const counter = vi.spyOn(mediaDeleteFailureCounter, 'add');
    const deleteObject = vi.fn(async (key: string) => {
      if (key.endsWith('bad.jpg')) throw new Error('storage is down');
    });
    const service = new MediaService(
      { deleteObject } as unknown as ObjectStoragePort,
      {} as AppConfig,
    );

    await expect(
      service.deleteObjects(['tenants/t/posture/bad.jpg', 'tenants/t/posture/good.jpg']),
    ).resolves.toBeUndefined();

    expect(deleteObject).toHaveBeenCalledTimes(2);
    expect(counter).toHaveBeenCalledTimes(1);
    expect(counter).toHaveBeenCalledWith(1);
  });
});
