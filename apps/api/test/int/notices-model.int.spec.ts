import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from './harness';
import type { TestDatabase } from './harness';

/**
 * Notices plan, step 1: the partial unique index `notices_open_key` keeps one open notice for each
 * tenant, user, type, and subject key. A resolved notice does not block a new open notice.
 */
describe('notices model (one open notice for each type and subject)', () => {
  let db: TestDatabase;
  const tenantId = randomUUID();
  let userId: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.owner.tenant.create({ data: { id: tenantId, name: 'Notices' } });
    const user = await db.owner.user.create({
      data: { email: `notices-${Date.now()}@test.local`, name: 'Owner', passwordHash: 'x' },
    });
    userId = user.id;
  });

  afterAll(async () => {
    await db.drop();
  });

  const open = (subjectKey: string, type: 'QUOTA_80' | 'QUOTA_100' = 'QUOTA_80') =>
    db.owner.notice.create({ data: { tenantId, userId, type, subjectKey } });

  it('has the partial unique index for open notices and the index for the unread count', async () => {
    const { rows } = await db.ownerPool.query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'notices' ORDER BY indexname`,
    );
    const byName = new Map(rows.map((row) => [row.indexname, row.indexdef]));
    expect(byName.get('notices_open_key')).toBe(
      'CREATE UNIQUE INDEX notices_open_key ON public.notices USING btree ("tenantId", "userId", type, "subjectKey") WHERE ("resolvedAt" IS NULL)',
    );
    expect(byName.get('notices_userId_readAt_resolvedAt_idx')).toBe(
      'CREATE INDEX "notices_userId_readAt_resolvedAt_idx" ON public.notices USING btree ("userId", "readAt", "resolvedAt")',
    );
  });

  it('writes the defaults: one occurrence, not read, not resolved', async () => {
    const notice = await open('quota:80:2026-11');
    expect(notice.occurrences).toBe(1);
    expect(notice.readAt).toBeNull();
    expect(notice.resolvedAt).toBeNull();
    expect(notice.clientId).toBeNull();
    expect(notice.anamnesisId).toBeNull();
    expect(notice.senderId).toBeNull();
  });

  it('refuses a second open notice with the same key', async () => {
    await open('quota:80:2026-12');
    await expect(open('quota:80:2026-12')).rejects.toMatchObject({ code: 'P2002' });
    const rows = await db.owner.notice.count({
      where: { tenantId, subjectKey: 'quota:80:2026-12' },
    });
    expect(rows).toBe(1);
  });

  it('accepts the same subject key for a different type', async () => {
    await open('quota:2027-01', 'QUOTA_80');
    await expect(open('quota:2027-01', 'QUOTA_100')).resolves.toBeDefined();
  });

  it('accepts a new open notice after the earlier one is resolved', async () => {
    const first = await open('quota:80:2027-02');
    await db.owner.notice.update({ where: { id: first.id }, data: { resolvedAt: new Date() } });
    const second = await open('quota:80:2027-02');
    expect(second.id).not.toBe(first.id);
    const rows = await db.owner.notice.findMany({
      where: { tenantId, subjectKey: 'quota:80:2027-02' },
      orderBy: { createdAt: 'asc' },
    });
    expect(rows.map((row) => row.resolvedAt === null)).toEqual([false, true]);
  });

  it('refuses occurrences below 1', async () => {
    await expect(
      db.owner.notice.create({
        data: { tenantId, userId, type: 'MESSAGE_FAILED', subjectKey: 'tenant', occurrences: 0 },
      }),
    ).rejects.toThrow(/notices_occurrences_check/);
  });

  it('deletes the notices of a client and of an anamnesis when the row is hard deleted (cascade)', async () => {
    const client = await db.owner.client.create({
      data: { tenantId, trainerId: userId, name: 'C', modality: 'PRESENCIAL' },
    });
    const template = await db.owner.anamnesisTemplate.create({
      data: { tenantId, name: 'T', version: 1, schema: { sections: [] } },
    });
    const anamnesis = await db.owner.anamnesis.create({
      data: {
        tenantId,
        clientId: client.id,
        templateId: template.id,
        templateVersion: 1,
        modalityAtRequest: 'PRESENCIAL',
        requestedById: userId,
        expiresAt: new Date(),
      },
    });
    await db.owner.notice.create({
      data: {
        tenantId,
        userId,
        type: 'ANAMNESIS_SUBMITTED',
        subjectKey: `anamnesis:${anamnesis.id}`,
        clientId: client.id,
        anamnesisId: anamnesis.id,
      },
    });
    await db.owner.notice.create({
      data: {
        tenantId,
        userId,
        type: 'CLIENT_REPLIED',
        subjectKey: `client:${client.id}`,
        clientId: client.id,
      },
    });
    await db.owner.anamnesis.delete({ where: { id: anamnesis.id } });
    expect(await db.owner.notice.count({ where: { clientId: client.id } })).toBe(1);
    await db.owner.client.delete({ where: { id: client.id } });
    expect(await db.owner.notice.count({ where: { clientId: client.id } })).toBe(0);
  });
});
