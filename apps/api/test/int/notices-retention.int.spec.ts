import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TenantJobs } from '../../src/jobs/tenant-jobs';
import { NoticeRetentionService } from '../../src/notices/notice-retention.service';
import { PrismaService } from '../../src/tenancy/prisma.service';
import { createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

const DAY_MS = 24 * 3600 * 1000;

/**
 * Notices plan, step 3: the retention of the notices. The daily job `notices.purge` deletes the notices
 * with no event in 90 days, one tenant for each child job. The removal of a member deletes the notices of
 * that member in that tenant.
 */
describe('notices retention (notices plan, step 3)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let prisma: PrismaService;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db);
    prisma = app.app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  /** Inserts one notice with the given last event time. The owner connection ignores RLS. */
  async function insertNotice(tenantId: string, userId: string, updatedAt: Date): Promise<string> {
    const row = await db.owner.notice.create({
      data: {
        tenantId,
        userId,
        type: 'QUOTA_80',
        subjectKey: `band:80:${randomUUID()}`,
        createdAt: updatedAt,
        updatedAt,
      },
      select: { id: true },
    });
    return row.id;
  }

  const idsOf = async (tenantId: string): Promise<string[]> =>
    (await db.owner.notice.findMany({ where: { tenantId }, select: { id: true } }))
      .map((row) => row.id)
      .sort();

  describe('the job notices.purge', () => {
    let tenantA: TrainerSession;
    let tenantB: TrainerSession;

    beforeAll(async () => {
      tenantA = await registerTrainer(app.http, 'notices-purge-a');
      tenantB = await registerTrainer(app.http, 'notices-purge-b');
    });

    it('deletes a notice with no event in 91 days and keeps a notice of 89 days, only in its tenant', async () => {
      const now = new Date();
      const old = new Date(now.getTime() - 91 * DAY_MS);
      const recent = new Date(now.getTime() - 89 * DAY_MS);
      await insertNotice(tenantA.tenantId, tenantA.userId, old);
      const keptA = await insertNotice(tenantA.tenantId, tenantA.userId, recent);
      const oldB = await insertNotice(tenantB.tenantId, tenantB.userId, old);
      const recentB = await insertNotice(tenantB.tenantId, tenantB.userId, recent);

      const handler = app.app.get(TenantJobs).handler('notices.purge');
      const targets = await handler.listTargets();
      expect(targets).toEqual(expect.arrayContaining([tenantA.tenantId, tenantB.tenantId]));
      expect(targets).not.toContain(null);

      await expect(handler.run(tenantA.tenantId, now)).resolves.toMatchObject({ purged: 1 });
      expect(await idsOf(tenantA.tenantId)).toEqual([keptA]);
      // The child job of tenant A does not touch tenant B.
      expect(await idsOf(tenantB.tenantId)).toEqual([oldB, recentB].sort());

      // Idempotent: a second run of the same tenant deletes nothing and has no error.
      await expect(handler.run(tenantA.tenantId, now)).resolves.toMatchObject({ purged: 0 });
      expect(await idsOf(tenantA.tenantId)).toEqual([keptA]);
    });

    it('deletes the notice e-mail log rows older than 30 days, only in its tenant', async () => {
      const now = new Date();
      const logRow = (tenant: TrainerSession, days: number) =>
        db.owner.noticeMailLog.create({
          data: {
            tenantId: tenant.tenantId,
            userId: tenant.userId,
            type: 'QUOTA_100',
            sentAt: new Date(now.getTime() - days * DAY_MS),
          },
          select: { id: true },
        });
      await logRow(tenantA, 31);
      const keptA = await logRow(tenantA, 29);
      const oldB = await logRow(tenantB, 31);
      const logIdsOf = async (tenantId: string): Promise<string[]> =>
        (await db.owner.noticeMailLog.findMany({ where: { tenantId }, select: { id: true } }))
          .map((row) => row.id)
          .sort();

      const handler = app.app.get(TenantJobs).handler('notices.purge');
      await expect(handler.run(tenantA.tenantId, now)).resolves.toMatchObject({ mailLogPurged: 1 });
      expect(await logIdsOf(tenantA.tenantId)).toEqual([keptA.id]);
      expect(await logIdsOf(tenantB.tenantId)).toEqual([oldB.id]);

      await expect(handler.run(tenantA.tenantId, now)).resolves.toMatchObject({ mailLogPurged: 0 });
    });

    it('needs a tenant: the platform target is refused', async () => {
      const handler = app.app.get(TenantJobs).handler('notices.purge');
      await expect(handler.run(null, new Date())).rejects.toThrowError(/tenant id/);
    });
  });

  describe('the removal of a member', () => {
    it('deletes the notices of that user in that tenant only', async () => {
      const owner = await registerTrainer(app.http, 'notices-member-owner');
      const other = await registerTrainer(app.http, 'notices-member-other');
      const member = await db.owner.user.create({
        data: { email: `notices-member-${randomUUID()}@test.local`, name: 'M', passwordHash: 'x' },
      });
      const role = await db.owner.role.findFirstOrThrow({
        where: { tenantId: null, key: 'TRAINER' },
      });
      const membership = await db.owner.membership.create({
        data: { userId: member.id, tenantId: owner.tenantId, roleId: role.id },
      });
      await db.owner.membership.create({
        data: { userId: member.id, tenantId: other.tenantId, roleId: role.id },
      });
      const now = new Date();
      await insertNotice(owner.tenantId, member.id, now);
      await insertNotice(owner.tenantId, member.id, now);
      const ownerNotice = await insertNotice(owner.tenantId, owner.userId, now);
      const memberInOther = await insertNotice(other.tenantId, member.id, now);

      const retention = app.app.get(NoticeRetentionService);
      const deleted = await prisma.forTenant(owner.tenantId).$transaction(async (tx) => {
        await tx.membership.delete({ where: { id: membership.id } });
        return retention.deleteForMember(tx, owner.tenantId, member.id);
      });

      expect(deleted).toBe(2);
      expect(await idsOf(owner.tenantId)).toEqual([ownerNotice]);
      expect(await idsOf(other.tenantId)).toEqual([memberInOther]);
    });

    it('a rollback of the removal keeps the notices (same transaction)', async () => {
      const owner = await registerTrainer(app.http, 'notices-member-rollback');
      const kept = await insertNotice(owner.tenantId, owner.userId, new Date());
      const retention = app.app.get(NoticeRetentionService);
      await expect(
        prisma.forTenant(owner.tenantId).$transaction(async (tx) => {
          await retention.deleteForMember(tx, owner.tenantId, owner.userId);
          throw new Error('rollback');
        }),
      ).rejects.toThrowError('rollback');
      expect(await idsOf(owner.tenantId)).toEqual([kept]);
    });
  });
});
