import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UserPrincipal } from '../authz/principal';
import { ValidationError } from '../common/errors/domain-error';
import type { AppConfig } from '../config/app-config';
import { MediaService, mediaDeleteFailureCounter } from './media.service';
import type { ObjectStoragePort } from './object-storage.port';

const user = {
  kind: 'user',
  userId: 'u1',
  tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
} as UserPrincipal;

function service() {
  const presignUpload = vi.fn().mockResolvedValue({
    url: 'http://storage/put',
    headers: { 'content-type': 'image/jpeg' },
    expiresAt: new Date('2026-10-17T10:05:00.000Z'),
  });
  const storage = { presignUpload } as unknown as ObjectStoragePort;
  const config = { MEDIA_SIGNED_URL_TTL_SECONDS: 300 } as AppConfig;
  return { media: new MediaService(storage, config), presignUpload };
}

describe('MediaService.createUpload (S7)', () => {
  it('issues an upload target for a posture photo image', async () => {
    const { media, presignUpload } = service();
    const target = await media.createUpload(user, {
      purpose: 'POSTURE_PHOTO',
      contentType: 'image/jpeg',
      sizeBytes: 10,
    });
    expect(target.key).toMatch(/\/POSTURE_PHOTO\/[0-9a-f-]{36}\.jpg$/);
    expect(presignUpload).toHaveBeenCalledOnce();
  });

  it('refuses a video for a posture photo', async () => {
    const { media, presignUpload } = service();
    const result = media.createUpload(user, {
      purpose: 'POSTURE_PHOTO',
      contentType: 'video/mp4',
      sizeBytes: 10,
    });
    await expect(result).rejects.toBeInstanceOf(ValidationError);
    await expect(result).rejects.toMatchObject({
      extensions: { errors: [{ path: 'contentType' }] },
    });
    expect(presignUpload).not.toHaveBeenCalled();
  });

  it('refuses the EXERCISE_MEDIA purpose, because no module uses it', async () => {
    const { media, presignUpload } = service();
    const result = media.createUpload(user, {
      purpose: 'EXERCISE_MEDIA',
      contentType: 'video/mp4',
      sizeBytes: 10,
    });
    await expect(result).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      extensions: { errors: [{ path: 'purpose' }] },
    });
    expect(presignUpload).not.toHaveBeenCalled();
  });
});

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
