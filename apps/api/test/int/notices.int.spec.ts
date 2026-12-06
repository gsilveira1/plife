import type { NoticeDto, NoticeType } from '@personallife/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Clock } from '../../src/common/clock';
import type { NoticeSubject } from '../../src/notices/notice-grouping';
import { NoticesService } from '../../src/notices/notices.service';
import type { RaisedNotice } from '../../src/notices/notices.service';
import { PrismaService } from '../../src/tenancy/prisma.service';
import {
  OffsetClock,
  createTestApp,
  createTestDatabase,
  insertClient,
  registerTrainer,
} from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

/**
 * Notices plan, step 2: the notice service (`raise`, `resolve`) and the routes of the caller. The service
 * runs in the tenant transaction of the caller; the routes read and change only the notices of the caller.
 */
describe('notices (service and API)', () => {
  const clock = new OffsetClock();
  let db: TestDatabase;
  let app: TestApp;
  let notices: NoticesService;
  let prisma: PrismaService;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      override: (builder) => builder.overrideProvider(Clock).useValue(clock),
    });
    notices = app.app.get(NoticesService);
    prisma = app.app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  /** Calls `raise` in a tenant transaction, as a domain module does. */
  const raise = (tenantId: string, type: NoticeType, subject: NoticeSubject) =>
    prisma
      .forTenant(tenantId)
      .$transaction((tx): Promise<RaisedNotice[]> => notices.raise(tx, tenantId, type, subject))
      .then(async (raised) => {
        await notices.afterCommit(raised);
        return raised;
      });

  const resolve = (tenantId: string, type: NoticeType, subjectKey: string) =>
    prisma
      .forTenant(tenantId)
      .$transaction((tx) => notices.resolve(tx, tenantId, type, subjectKey));

  const rowsOf = (tenantId: string, subjectKey: string) =>
    db.owner.notice.findMany({ where: { tenantId, subjectKey }, orderBy: { createdAt: 'asc' } });

  const list = async (session: TrainerSession, query: Record<string, string | number> = {}) => {
    const response = await request(app.http)
      .get('/v1/notices')
      .query(query)
      .set(auth(session.accessToken))
      .expect(200);
    return response.body as { items: NoticeDto[]; nextCursor: string | null };
  };

  const count = async (session: TrainerSession) => {
    const response = await request(app.http)
      .get('/v1/notices/count')
      .set(auth(session.accessToken))
      .expect(200);
    return (response.body as { unread: number }).unread;
  };

  /** A TRAINER-only colleague of the tenant of `owner`, with an access token. */
  async function colleagueOf(owner: TrainerSession): Promise<TrainerSession> {
    const user = await db.owner.user.create({
      data: {
        email: `notices-colleague-${Date.now()}-${Math.random()}@test.local`,
        name: 'Colleague',
        passwordHash: 'x',
      },
    });
    const role = await db.owner.role.findFirstOrThrow({
      where: { tenantId: null, key: 'TRAINER' },
    });
    await db.owner.membership.create({
      data: { userId: user.id, tenantId: owner.tenantId, roleId: role.id },
    });
    const { TokenService } = await import('../../src/auth/token.service.js');
    const signed = await app.app.get(TokenService).signAccessToken({
      sub: user.id,
      tenantId: owner.tenantId,
      roleIds: [role.id],
    });
    return { ...owner, accessToken: signed.token, userId: user.id, email: user.email };
  }

  describe('raise and resolve (grouping rules)', () => {
    let owner: TrainerSession;

    beforeAll(async () => {
      owner = await registerTrainer(app.http, 'notices-raise');
    });

    it('the tenant owner is the recipient; a new notice is created with one occurrence', async () => {
      const raised = await raise(owner.tenantId, 'QUOTA_80', { subjectKey: 'band:80:2026-12' });
      expect(raised).toEqual([
        {
          tenantId: owner.tenantId,
          type: 'QUOTA_80',
          noticeId: expect.any(String),
          userId: owner.userId,
          created: true,
        },
      ]);
      const [row] = await rowsOf(owner.tenantId, 'band:80:2026-12');
      expect(row).toMatchObject({ userId: owner.userId, occurrences: 1, readAt: null });
    });

    it('a second raise joins the open notice: occurrences 2, readAt reset, updatedAt moved', async () => {
      const client = await insertClient(db, owner.tenantId, owner.userId);
      const subject = { subjectKey: `client:${client.id}`, clientId: client.id };
      const [first] = await raise(owner.tenantId, 'CLIENT_REPLIED', subject);
      await request(app.http)
        .post(`/v1/notices/${first!.noticeId}/read`)
        .set(auth(owner.accessToken))
        .expect(204);
      const [readRow] = await rowsOf(owner.tenantId, subject.subjectKey);
      expect(readRow?.readAt).not.toBeNull();

      clock.offsetMs += 60_000;
      const [second] = await raise(owner.tenantId, 'CLIENT_REPLIED', subject);

      expect(second).toMatchObject({
        noticeId: first!.noticeId,
        userId: owner.userId,
        created: false,
      });
      const rows = await rowsOf(owner.tenantId, subject.subjectKey);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ occurrences: 2, readAt: null, clientId: client.id });
      expect(rows[0]!.updatedAt.getTime()).toBeGreaterThan(readRow!.updatedAt.getTime());
    });

    it('resolve then raise: the resolved notice stays and a new notice is created', async () => {
      const key = 'band:100:2026-12';
      const [first] = await raise(owner.tenantId, 'QUOTA_100', { subjectKey: key });
      await expect(resolve(owner.tenantId, 'QUOTA_100', key)).resolves.toBe(1);
      await expect(resolve(owner.tenantId, 'QUOTA_100', key)).resolves.toBe(0);

      const [second] = await raise(owner.tenantId, 'QUOTA_100', { subjectKey: key });

      expect(second?.created).toBe(true);
      expect(second?.noticeId).not.toBe(first?.noticeId);
      const rows = await rowsOf(owner.tenantId, key);
      expect(rows.map((row) => [row.id, row.resolvedAt !== null, row.occurrences])).toEqual([
        [first!.noticeId, true, 1],
        [second!.noticeId, false, 1],
      ]);
    });

    it('five parallel raises give one open notice with five occurrences', async () => {
      const key = 'sender:parallel';
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          raise(owner.tenantId, 'OWN_NUMBER_DOWN', { subjectKey: key }),
        ),
      );
      const rows = await rowsOf(owner.tenantId, key);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.occurrences).toBe(5);
      expect(results.flat().filter((r) => r.created)).toHaveLength(1);
    });

    it('a rollback of the caller removes the notice (the notice commits with the domain change)', async () => {
      const key = 'band:80:rollback';
      await expect(
        prisma.forTenant(owner.tenantId).$transaction(async (tx) => {
          await notices.raise(tx, owner.tenantId, 'QUOTA_80', { subjectKey: key });
          throw new Error('domain change failed');
        }),
      ).rejects.toThrow('domain change failed');
      await expect(rowsOf(owner.tenantId, key)).resolves.toEqual([]);
    });

    it('every tenant owner gets a notice; a TRAINER-only member does not', async () => {
      const second = await colleagueOf(owner);
      const ownerRole = await db.owner.role.findFirstOrThrow({
        where: { tenantId: null, key: 'TENANT_OWNER' },
      });
      await db.owner.membership.create({
        data: { userId: second.userId, tenantId: owner.tenantId, roleId: ownerRole.id },
      });
      const trainerOnly = await colleagueOf(owner);

      const raised = await raise(owner.tenantId, 'MESSAGE_FAILED', { subjectKey: 'tenant' });

      expect(raised.map((r) => r.userId).sort()).toEqual([owner.userId, second.userId].sort());
      expect(raised.map((r) => r.userId)).not.toContain(trainerOnly.userId);
    });
  });

  describe('routes of the caller', () => {
    it('count and the unread tab exclude the read and the resolved notices; the all tab has all', async () => {
      const owner = await registerTrainer(app.http, 'notices-count');
      const [unread] = await raise(owner.tenantId, 'QUOTA_80', { subjectKey: 'band:80:a' });
      const [read] = await raise(owner.tenantId, 'QUOTA_80', { subjectKey: 'band:80:b' });
      const [resolved] = await raise(owner.tenantId, 'QUOTA_80', { subjectKey: 'band:80:c' });
      await request(app.http)
        .post(`/v1/notices/${read!.noticeId}/read`)
        .set(auth(owner.accessToken))
        .expect(204);
      await resolve(owner.tenantId, 'QUOTA_80', 'band:80:c');

      expect(await count(owner)).toBe(1);
      expect((await list(owner)).items.map((n) => n.id)).toEqual([unread!.noticeId]);
      const all = await list(owner, { tab: 'all' });
      expect(all.items.map((n) => n.id).sort()).toEqual(
        [unread!.noticeId, read!.noticeId, resolved!.noticeId].sort(),
      );
    });

    it('the list is sorted on updatedAt DESC and pages with the cursor', async () => {
      const owner = await registerTrainer(app.http, 'notices-page');
      const ids: string[] = [];
      for (const key of ['p1', 'p2', 'p3']) {
        clock.offsetMs += 1_000;
        const [raised] = await raise(owner.tenantId, 'MESSAGE_FAILED', { subjectKey: key });
        ids.push(raised!.noticeId);
      }
      clock.offsetMs += 1_000;
      await raise(owner.tenantId, 'MESSAGE_FAILED', { subjectKey: 'p1' }); // p1 moves to the top.

      const first = await list(owner, { tab: 'all', limit: 2 });
      expect(first.items.map((n) => n.id)).toEqual([ids[0], ids[2]]);
      expect(first.items[0]).toMatchObject({ occurrences: 2, urgent: false });
      expect(first.nextCursor).not.toBeNull();
      const second = await list(owner, { tab: 'all', limit: 2, cursor: first.nextCursor! });
      expect(second.items.map((n) => n.id)).toEqual([ids[1]]);
      expect(second.nextCursor).toBeNull();

      await request(app.http)
        .get('/v1/notices')
        .query({ cursor: Buffer.from('x|not-a-uuid').toString('base64url') })
        .set(auth(owner.accessToken))
        .expect(400);
    });

    it('user A never sees the notices of user B of the same tenant', async () => {
      const owner = await registerTrainer(app.http, 'notices-users');
      const colleague = await colleagueOf(owner);
      const [mine] = await raise(owner.tenantId, 'QUOTA_80', { subjectKey: 'band:80:mine' });
      const theirs = await db.owner.notice.create({
        data: {
          tenantId: owner.tenantId,
          userId: colleague.userId,
          type: 'QUOTA_80',
          subjectKey: 'band:80:theirs',
          updatedAt: new Date(),
        },
      });

      expect((await list(owner, { tab: 'all' })).items.map((n) => n.id)).toEqual([mine!.noticeId]);
      expect((await list(colleague, { tab: 'all' })).items.map((n) => n.id)).toEqual([theirs.id]);
      expect(await count(colleague)).toBe(1);
      // markRead on the notice of another user is 404 and changes nothing.
      const denied = await request(app.http)
        .post(`/v1/notices/${theirs.id}/read`)
        .set(auth(owner.accessToken))
        .expect(404);
      expect(denied.body.code).toBe('NOT_FOUND');
      const after = await db.owner.notice.findUniqueOrThrow({ where: { id: theirs.id } });
      expect(after.readAt).toBeNull();
    });

    it('read-all changes only the rows of the caller and keeps updatedAt', async () => {
      const owner = await registerTrainer(app.http, 'notices-read-all');
      const colleague = await colleagueOf(owner);
      await raise(owner.tenantId, 'QUOTA_80', { subjectKey: 'band:80:x' });
      await raise(owner.tenantId, 'QUOTA_80', { subjectKey: 'band:80:y' });
      const theirs = await db.owner.notice.create({
        data: {
          tenantId: owner.tenantId,
          userId: colleague.userId,
          type: 'QUOTA_80',
          subjectKey: 'band:80:z',
          updatedAt: new Date(),
        },
      });
      const before = await db.owner.notice.findMany({ where: { userId: owner.userId } });

      await request(app.http).post('/v1/notices/read-all').set(auth(owner.accessToken)).expect(204);

      expect(await count(owner)).toBe(0);
      const mine = await db.owner.notice.findMany({ where: { userId: owner.userId } });
      expect(mine.every((row) => row.readAt !== null)).toBe(true);
      expect(mine.map((row) => row.updatedAt.getTime()).sort()).toEqual(
        before.map((row) => row.updatedAt.getTime()).sort(),
      );
      const other = await db.owner.notice.findUniqueOrThrow({ where: { id: theirs.id } });
      expect(other.readAt).toBeNull();
    });

    it('markRead gives 404 for an unknown id and 400 for an id that is not a UUID', async () => {
      const owner = await registerTrainer(app.http, 'notices-404');
      await request(app.http)
        .post('/v1/notices/6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f99/read')
        .set(auth(owner.accessToken))
        .expect(404);
      await request(app.http)
        .post('/v1/notices/not-a-uuid/read')
        .set(auth(owner.accessToken))
        .expect(400);
    });

    it('tenant isolation: a trainer of tenant B neither sees nor marks a notice of tenant A', async () => {
      const ownerA = await registerTrainer(app.http, 'notices-tenant-a');
      const ownerB = await registerTrainer(app.http, 'notices-tenant-b');
      const [noticeA] = await raise(ownerA.tenantId, 'QUOTA_100', { subjectKey: 'band:100:a' });

      expect((await list(ownerB, { tab: 'all' })).items).toEqual([]);
      expect(await count(ownerB)).toBe(0);
      await request(app.http)
        .post(`/v1/notices/${noticeA!.noticeId}/read`)
        .set(auth(ownerB.accessToken))
        .expect(404);
      await request(app.http)
        .post('/v1/notices/read-all')
        .set(auth(ownerB.accessToken))
        .expect(204);
      const row = await db.owner.notice.findUniqueOrThrow({ where: { id: noticeA!.noticeId } });
      expect(row.readAt).toBeNull();
    });

    it('the client name comes at read time and is null for an anonymized client (RC05)', async () => {
      const owner = await registerTrainer(app.http, 'notices-names');
      const ana = await insertClient(db, owner.tenantId, owner.userId, { name: 'Ana Notice' });
      const gone = await insertClient(db, owner.tenantId, owner.userId, { name: 'Bruno Notice' });
      await raise(owner.tenantId, 'CLIENT_REPLIED', {
        subjectKey: `client:${ana.id}`,
        clientId: ana.id,
      });
      await raise(owner.tenantId, 'CLIENT_OPTED_OUT', {
        subjectKey: `client:${gone.id}`,
        clientId: gone.id,
      });
      await raise(owner.tenantId, 'QUOTA_100', { subjectKey: 'band:100:names' });
      await db.owner.client.update({
        where: { id: gone.id },
        data: { deletedAt: new Date(), anonymizedAt: new Date() },
      });

      const items = (await list(owner, { tab: 'all' })).items;
      const nameOf = (clientId: string | null) => items.find((n) => n.clientId === clientId);
      expect(nameOf(ana.id)?.clientName).toBe('Ana Notice');
      expect(nameOf(gone.id)?.clientName).toBeNull();
      expect(nameOf(null)).toMatchObject({ clientName: null, urgent: true });

      // The notice rows keep no name (RC05).
      const raw = await db.ownerPool.query<{ row: string }>(
        `SELECT row_to_json(n)::text AS row FROM notices n WHERE "tenantId" = $1`,
        [owner.tenantId],
      );
      for (const { row } of raw.rows) expect(row).not.toMatch(/Ana Notice|Bruno Notice/);
    });

    it('needs a user session: 401 without a token', async () => {
      await request(app.http).get('/v1/notices/count').expect(401);
      await request(app.http).get('/v1/notices').expect(401);
      await request(app.http).post('/v1/notices/read-all').expect(401);
    });
  });
});
