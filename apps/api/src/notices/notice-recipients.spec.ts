import { describe, expect, it, vi } from 'vitest';
import type { TenantTx } from '../tenancy/prisma.service';
import { noticeRecipients } from './notice-recipients';
import { OWNER, TENANT } from './__tests__/fixtures';

const SECOND_OWNER = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f09';

function txWith(rows: { userId: string }[]) {
  const findMany = vi.fn(async () => rows);
  return { tx: { membership: { findMany } } as unknown as TenantTx, findMany };
}

describe('noticeRecipients (the single recipient rule of section 4)', () => {
  it('reads the members of the tenant with the system role TENANT_OWNER, in the transaction', async () => {
    const { tx, findMany } = txWith([{ userId: OWNER }]);
    await expect(noticeRecipients(tx, TENANT)).resolves.toEqual([OWNER]);
    expect(findMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT, role: { key: 'TENANT_OWNER', system: true } },
      select: { userId: true },
      distinct: ['userId'],
      orderBy: { userId: 'asc' },
    });
  });

  it('returns each owner one time', async () => {
    const { tx } = txWith([{ userId: OWNER }, { userId: SECOND_OWNER }, { userId: OWNER }]);
    await expect(noticeRecipients(tx, TENANT)).resolves.toEqual([OWNER, SECOND_OWNER]);
  });

  it('returns an empty list when the tenant has no owner', async () => {
    const { tx } = txWith([]);
    await expect(noticeRecipients(tx, TENANT)).resolves.toEqual([]);
  });
});
