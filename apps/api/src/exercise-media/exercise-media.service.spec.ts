import { STORAGE_QUOTA_BYTES_BY_PLAN } from '@personallife/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import { Clock } from '../common/clock';
import { DomainError, ForbiddenError } from '../common/errors/domain-error';
import type { AppConfig } from '../config/app-config';
import type { ExerciseMedia as ExerciseMediaRow } from '../generated/prisma/client';
import { rawMediaKey } from '../media/media-keys';
import type { ObjectStoragePort } from '../media/object-storage.port';
import type { TenantTx } from '../tenancy/prisma.service';
import { ExerciseMediaReader } from './exercise-media.reader';
import type { ExerciseMediaRepository } from './exercise-media.repository';
import { ExerciseMediaService } from './exercise-media.service';
import type { MediaOwnerScope } from './media-owner-scope';
import type { MediaProcessQueue } from './media-process.queue';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const USER = '00000000-0000-4000-8000-0000000000bb';
const EXERCISE = '00000000-0000-4000-8000-0000000000ee';
const MEDIA = '00000000-0000-4000-8000-0000000000dd';
const NOW = new Date('2026-10-18T12:00:00.000Z');

function pendingRow(overrides: Partial<ExerciseMediaRow> = {}): ExerciseMediaRow {
  return {
    id: MEDIA,
    tenantId: TENANT,
    exerciseId: EXERCISE,
    kind: 'IMAGE',
    status: 'PENDING',
    position: 0,
    rawKey: rawMediaKey(TENANT, MEDIA, 'image/jpeg'),
    sha256: null,
    variants: null,
    bytes: 1000,
    durationSec: null,
    youtubeId: null,
    caption: null,
    source: null,
    license: null,
    sourceCommit: null,
    attribution: null,
    failReason: null,
    createdById: USER,
    createdAt: NOW,
    updatedAt: NOW,
    processedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

function setup(row: ExerciseMediaRow | null = pendingRow()) {
  const db = {} as TenantTx;
  const scope: MediaOwnerScope = {
    owner: 'TENANT',
    tenantId: TENANT,
    actorId: USER,
    transaction: vi.fn((fn: (tx: TenantTx) => Promise<unknown>) => fn(db)) as never,
  };
  const repository = {
    lockOwner: vi.fn(async () => undefined),
    findTargetExercise: vi.fn(async () => ({ id: EXERCISE, tenantId: null })),
    countActive: vi.fn(async () => 0),
    countInFlight: vi.fn(async () => 0),
    maxPosition: vi.fn(async () => null),
    usedBytes: vi.fn(async () => 0),
    planOf: vi.fn(async () => 'FREE' as const),
    create: vi.fn(async (_db: TenantTx, data: Partial<ExerciseMediaRow>) => ({
      ...pendingRow(),
      ...data,
    })),
    findById: vi.fn(async () => row),
    setUploadedBytes: vi.fn(async (_db: TenantTx, _id: string, bytes: number) => ({
      ...pendingRow(),
      bytes,
    })),
    markFailed: vi.fn(async () => pendingRow({ status: 'FAILED' })),
    softDelete: vi.fn(async () => pendingRow({ deletedAt: NOW })),
    clearRawKey: vi.fn(async () => undefined),
  };
  const storage = {
    headObject: vi.fn(async () => ({ sizeBytes: 1000, contentType: 'image/jpeg' })),
    deleteObject: vi.fn(async () => undefined),
    presignUpload: vi.fn(async () => ({
      url: 'https://storage.test/upload',
      headers: { 'content-type': 'image/jpeg' },
      expiresAt: NOW,
    })),
  };
  const queue = { enqueue: vi.fn(async () => true) };
  const audit = { record: vi.fn(async () => ({ id: 'audit' })) };
  const clock = new Clock();
  vi.spyOn(clock, 'now').mockReturnValue(NOW);
  const config = {
    mediaPublicBaseUrl: 'https://cdn.test/media',
    MEDIA_SIGNED_URL_TTL_SECONDS: 900,
    MEDIA_MAX_IN_FLIGHT_PER_TENANT: 10,
  } as AppConfig;
  const service = new ExerciseMediaService(
    repository as unknown as ExerciseMediaRepository,
    new ExerciseMediaReader(repository as unknown as ExerciseMediaRepository, config),
    storage as unknown as ObjectStoragePort,
    queue as unknown as MediaProcessQueue,
    audit as unknown as AuditService,
    clock,
    config,
  );
  return { service, scope, repository, storage, queue, audit };
}

async function domainErrorOf(promise: Promise<unknown>): Promise<DomainError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('expected a DomainError');
}

const upload = {
  contentType: 'image/jpeg' as const,
  sizeBytes: 1000,
  rightsConfirmed: true as const,
};

describe('ExerciseMediaService.createUpload', () => {
  it('creates a PENDING item with the declared size and signs the exact size in the raw bucket', async () => {
    const { service, scope, repository, storage, audit } = setup();
    const result = await service.createUpload(scope, EXERCISE, upload);
    expect(repository.lockOwner).toHaveBeenCalledWith({}, TENANT);
    const data = repository.create.mock.calls[0]![1];
    expect(data).toMatchObject({
      tenantId: TENANT,
      exerciseId: EXERCISE,
      kind: 'IMAGE',
      status: 'PENDING',
      position: 0,
      bytes: 1000,
    });
    expect(data.rawKey).toBe(rawMediaKey(TENANT, result.mediaId, 'image/jpeg'));
    expect(storage.presignUpload).toHaveBeenCalledWith(
      expect.objectContaining({ bucket: 'raw', sizeBytes: 1000, key: data.rawKey }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'exercise-media.upload', targetId: result.mediaId }),
      {},
    );
  });

  it('refuses the seventh item and creates nothing', async () => {
    const { service, scope, repository } = setup();
    repository.countActive.mockResolvedValue(6);
    const error = await domainErrorOf(service.createUpload(scope, EXERCISE, upload));
    expect(error.code).toBe('MEDIA_LIMIT_REACHED');
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('R-S3: refuses a new upload when the tenant has the maximum of items in processing', async () => {
    const { service, scope, repository } = setup();
    repository.countInFlight.mockResolvedValue(10);
    const error = await domainErrorOf(service.createUpload(scope, EXERCISE, upload));
    expect(error.code).toBe('MEDIA_LIMIT_REACHED');
    expect(error.extensions['reason']).toBe('IN_FLIGHT');
    expect(repository.countInFlight).toHaveBeenCalledWith({}, TENANT);
    // The check runs under the lock of the owner, like RN36 and the quota.
    expect(repository.lockOwner.mock.invocationCallOrder[0]).toBeLessThan(
      repository.countInFlight.mock.invocationCallOrder[0]!,
    );
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('R-S3: accepts an upload below the limit of items in processing', async () => {
    const { service, scope, repository } = setup();
    repository.countInFlight.mockResolvedValue(9);
    await service.createUpload(scope, EXERCISE, upload);
    expect(repository.create).toHaveBeenCalled();
  });

  it('counts the used bytes and refuses a file over the quota of the plan', async () => {
    const { service, scope, repository } = setup();
    repository.usedBytes.mockResolvedValue(STORAGE_QUOTA_BYTES_BY_PLAN.FREE - 999);
    const error = await domainErrorOf(service.createUpload(scope, EXERCISE, upload));
    expect(error.code).toBe('STORAGE_QUOTA_EXCEEDED');
    expect(error.status).toBe(409);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('does not check a quota for the platform', async () => {
    const { service, scope, repository } = setup();
    const platform: MediaOwnerScope = { ...scope, owner: 'PLATFORM', tenantId: null };
    await service.createUpload(platform, EXERCISE, upload);
    expect(repository.usedBytes).not.toHaveBeenCalled();
    // The RepDB import makes many PENDING platform items: no limit of items in processing either.
    expect(repository.countInFlight).not.toHaveBeenCalled();
    expect(repository.create.mock.calls[0]![1]).toMatchObject({ tenantId: null });
  });

  it('answers 404 when the exercise is not visible', async () => {
    const { service, scope, repository } = setup();
    repository.findTargetExercise.mockResolvedValue(null as never);
    expect((await domainErrorOf(service.createUpload(scope, EXERCISE, upload))).status).toBe(404);
  });
});

describe('ExerciseMediaService.complete', () => {
  it('checks the stored file and sends media.process with the owner of the item', async () => {
    const { service, scope, queue, storage } = setup();
    const dto = await service.complete(scope, EXERCISE, MEDIA);
    expect(storage.headObject).toHaveBeenCalledWith('raw', pendingRow().rawKey);
    expect(queue.enqueue).toHaveBeenCalledWith({ mediaId: MEDIA, tenantId: TENANT });
    expect(dto.status).toBe('PENDING');
  });

  it('keeps the stored size when the file is smaller than declared', async () => {
    const { service, scope, storage, repository } = setup();
    storage.headObject.mockResolvedValue({ sizeBytes: 700, contentType: 'image/jpeg' });
    await service.complete(scope, EXERCISE, MEDIA);
    expect(repository.setUploadedBytes).toHaveBeenCalledWith({}, MEDIA, 700);
  });

  it('does not send an item that the worker already took', async () => {
    const { service, scope, queue, storage } = setup(pendingRow({ status: 'PROCESSING' }));
    const dto = await service.complete(scope, EXERCISE, MEDIA);
    expect(dto.status).toBe('PROCESSING');
    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(storage.headObject).not.toHaveBeenCalled();
  });

  it('refuses with 409 when the file is not in the storage, and sends nothing', async () => {
    const { service, scope, queue, storage } = setup();
    storage.headObject.mockResolvedValue(null as never);
    const error = await domainErrorOf(service.complete(scope, EXERCISE, MEDIA));
    expect(error.status).toBe(409);
    expect(error.extensions['reason']).toBe('UPLOAD_MISSING');
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('marks the item FAILED (TOO_LARGE) when the file is larger than declared', async () => {
    const { service, scope, queue, storage, repository } = setup();
    storage.headObject.mockResolvedValue({ sizeBytes: 1001, contentType: 'image/jpeg' });
    const error = await domainErrorOf(service.complete(scope, EXERCISE, MEDIA));
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(repository.markFailed).toHaveBeenCalledWith({}, MEDIA, 'TOO_LARGE', NOW);
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('keeps the item PENDING and answers when the queue is not available', async () => {
    const { service, scope, queue } = setup();
    queue.enqueue.mockRejectedValue(new Error('queue down'));
    const dto = await service.complete(scope, EXERCISE, MEDIA);
    expect(dto.status).toBe('PENDING');
  });

  it('refuses to confirm a YouTube item', async () => {
    const { service, scope } = setup(
      pendingRow({ kind: 'YOUTUBE', status: 'READY', youtubeId: 'dQw4w9WgXcQ', rawKey: null }),
    );
    expect((await domainErrorOf(service.complete(scope, EXERCISE, MEDIA))).status).toBe(409);
  });

  it('answers 403 when a tenant confirms a platform item', async () => {
    const { service, scope } = setup(pendingRow({ tenantId: null }));
    await expect(service.complete(scope, EXERCISE, MEDIA)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('ExerciseMediaService.addYoutube', () => {
  it('creates a READY item with the video id and no bytes', async () => {
    const { service, scope, repository } = setup();
    const dto = await service.addYoutube(scope, EXERCISE, {
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      rightsConfirmed: true,
    });
    expect(repository.create.mock.calls[0]![1]).toMatchObject({
      kind: 'YOUTUBE',
      status: 'READY',
      youtubeId: 'dQw4w9WgXcQ',
      bytes: 0,
      processedAt: NOW,
    });
    expect(dto.youtubeId).toBe('dQw4w9WgXcQ');
  });
});

describe('ExerciseMediaService.remove (R-S1)', () => {
  it.each(['PENDING', 'PROCESSING', 'FAILED'] as const)(
    'deletes the raw object of a %s item at once and clears the raw key',
    async (status) => {
      const { service, scope, repository, storage } = setup(pendingRow({ status }));
      await service.remove(scope, EXERCISE, MEDIA);
      expect(repository.softDelete).toHaveBeenCalledWith({}, MEDIA, NOW);
      expect(storage.deleteObject).toHaveBeenCalledWith(pendingRow().rawKey, 'raw');
      expect(repository.clearRawKey).toHaveBeenCalledWith({}, MEDIA, pendingRow().rawKey);
      // The soft delete commits first: the raw object is deleted after the transaction.
      expect(repository.softDelete.mock.invocationCallOrder[0]).toBeLessThan(
        storage.deleteObject.mock.invocationCallOrder[0]!,
      );
    },
  );

  it('keeps the raw object of a READY item for the raw retention', async () => {
    const { service, scope, repository, storage } = setup(pendingRow({ status: 'READY' }));
    await service.remove(scope, EXERCISE, MEDIA);
    expect(repository.softDelete).toHaveBeenCalled();
    expect(storage.deleteObject).not.toHaveBeenCalled();
    expect(repository.clearRawKey).not.toHaveBeenCalled();
  });

  it('does nothing in the storage for an item without a raw key (YouTube)', async () => {
    const { service, scope, storage } = setup(
      pendingRow({ kind: 'YOUTUBE', status: 'READY', youtubeId: 'dQw4w9WgXcQ', rawKey: null }),
    );
    await service.remove(scope, EXERCISE, MEDIA);
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });

  it('keeps the raw key for the worker sweep and still answers when the storage delete fails', async () => {
    const { service, scope, repository, storage } = setup();
    storage.deleteObject.mockRejectedValue(new Error('storage down'));
    await expect(service.remove(scope, EXERCISE, MEDIA)).resolves.toBeUndefined();
    expect(repository.softDelete).toHaveBeenCalled();
    expect(repository.clearRawKey).not.toHaveBeenCalled();
  });
});

describe('ExerciseMediaService.storageUsage', () => {
  it('gives the used bytes and the limit of the plan', async () => {
    const { service, scope, repository } = setup();
    repository.usedBytes.mockResolvedValue(1234);
    await expect(service.storageUsage(scope)).resolves.toEqual({
      usedBytes: 1234,
      limitBytes: STORAGE_QUOTA_BYTES_BY_PLAN.FREE,
      plan: 'FREE',
    });
  });
});
