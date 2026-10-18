import { describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../common/errors/domain-error';
import type { TenantTx } from '../tenancy/prisma.service';
import { findClientOrThrow, findClientRefOrThrow } from './client-lookup';

const ID = '11111111-1111-4111-8111-111111111111';

function dbWith(row: Record<string, unknown> | null) {
  const client = {
    findUnique: vi.fn(async () => row),
    findFirst: vi.fn(async () => row),
  };
  return { db: { client } as unknown as TenantTx, client };
}

describe('client lookup (finding A10)', () => {
  it('gives the full row of a visible client', async () => {
    const row = { id: ID, trainerId: 'trainer', deletedAt: null, sex: 'F' };
    const { db, client } = dbWith(row);
    await expect(findClientOrThrow(db, ID)).resolves.toBe(row);
    expect(client.findUnique).toHaveBeenCalledWith({ where: { id: ID } });
  });

  it('answers 404 for a missing or a soft-deleted client', async () => {
    await expect(findClientOrThrow(dbWith(null).db, ID)).rejects.toBeInstanceOf(NotFoundError);
    const deleted = dbWith({ id: ID, trainerId: 'trainer', deletedAt: new Date() });
    await expect(findClientOrThrow(deleted.db, ID)).rejects.toThrow('Client not found');
  });

  it('reads only the id and the owner for the policy, and hides a soft-deleted client in the query', async () => {
    const { db, client } = dbWith({ id: ID, trainerId: 'trainer' });
    await expect(findClientRefOrThrow(db, ID)).resolves.toEqual({ id: ID, trainerId: 'trainer' });
    expect(client.findFirst).toHaveBeenCalledWith({
      where: { id: ID, deletedAt: null },
      select: { id: true, trainerId: true },
    });
    await expect(findClientRefOrThrow(dbWith(null).db, ID)).rejects.toThrow('Client not found');
  });
});
