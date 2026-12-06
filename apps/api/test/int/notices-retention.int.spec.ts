import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TenantJobs } from '../../src/jobs/tenant-jobs';
import { createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

const DAY_MS = 24 * 3600 * 1000;

/**
 * Notices plan, step 3: the retention of the notices. The daily job `notices.purge` deletes the notices
 * with no event in 90 days, one tenant for each child job.
 */
describe('notices retention (notices plan, step 3)', () => {
  let db: TestDatabase;
  let app: TestApp;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db);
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

      await expect(handler.run(tenantA.tenantId, now)).resolves.toEqual({ purged: 1 });
      expect(await idsOf(tenantA.tenantId)).toEqual([keptA]);
      // The child job of tenant A does not touch tenant B.
      expect(await idsOf(tenantB.tenantId)).toEqual([oldB, recentB].sort());

      // Idempotent: a second run of the same tenant deletes nothing and has no error.
      await expect(handler.run(tenantA.tenantId, now)).resolves.toEqual({ purged: 0 });
      expect(await idsOf(tenantA.tenantId)).toEqual([keptA]);
    });

    it('needs a tenant: the platform target is refused', async () => {
      const handler = app.app.get(TenantJobs).handler('notices.purge');
      await expect(handler.run(null, new Date())).rejects.toThrowError(/tenant id/);
    });
  });
});
