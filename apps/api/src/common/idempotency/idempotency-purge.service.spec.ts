import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../tenancy/prisma.service';
import { IdempotencyPurgeService } from './idempotency-purge.service';

function fakePrisma(count: number) {
  const tenantDelete = vi.fn().mockResolvedValue({ count });
  const baseDelete = vi.fn().mockResolvedValue({ count });
  const forTenant = vi.fn(() => ({ idempotencyKey: { deleteMany: tenantDelete } }));
  const prisma = {
    forTenant,
    base: { idempotencyKey: { deleteMany: baseDelete } },
  } as unknown as PrismaService;
  return { prisma, forTenant, tenantDelete, baseDelete };
}

describe('IdempotencyPurgeService (S3/A7)', () => {
  const now = new Date('2026-10-17T10:00:00.000Z');

  it('deletes the expired rows of one tenant through the tenant client (RLS)', async () => {
    const fake = fakePrisma(3);
    const service = new IdempotencyPurgeService(fake.prisma);
    await expect(service.purgeExpired('t1', now)).resolves.toBe(3);
    expect(fake.forTenant).toHaveBeenCalledWith('t1');
    expect(fake.tenantDelete).toHaveBeenCalledWith({
      where: { tenantId: 't1', expiresAt: { lte: now } },
    });
    expect(fake.baseDelete).not.toHaveBeenCalled();
  });

  it('deletes the expired platform rows without a tenant context when the tenant is null', async () => {
    const fake = fakePrisma(1);
    const service = new IdempotencyPurgeService(fake.prisma);
    await expect(service.purgeExpired(null, now)).resolves.toBe(1);
    expect(fake.forTenant).not.toHaveBeenCalled();
    expect(fake.baseDelete).toHaveBeenCalledWith({
      where: { tenantId: null, expiresAt: { lte: now } },
    });
  });

  it('logs and throws a failure; it does not hide it', async () => {
    const fake = fakePrisma(0);
    fake.tenantDelete.mockRejectedValueOnce(new Error('db down'));
    const service = new IdempotencyPurgeService(fake.prisma);
    await expect(service.purgeExpired('t1', now)).rejects.toThrowError('db down');
  });
});
