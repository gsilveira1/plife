import { describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../common/errors/domain-error';
import type { Notice } from '../generated/prisma/client';
import { NOTICE_CURSOR } from './notices.repository';
import type { NoticeMailSender } from './notice-mail.queue';
import type { NoticesRepository } from './notices.repository';
import { NoticesService } from './notices.service';
import {
  ANAMNESIS,
  CLIENT,
  NOTICE,
  NOW,
  OWNER,
  TENANT,
  fakePrisma,
  fixedClock,
  noticeRow,
  owner,
} from './__tests__/fixtures';

const SECOND_OWNER = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f09';
const OTHER_CLIENT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f0a';
const SUBJECT = { subjectKey: `anamnesis:${ANAMNESIS}`, clientId: CLIENT, anamnesisId: ANAMNESIS };

function setup(recipients: string[] = [OWNER]) {
  const { prisma, db, tx } = fakePrisma();
  const repository = {
    upsertOpen: vi.fn(async (_tx: unknown, input: { id: string; userId: string }) => ({
      noticeId: input.id,
      created: true,
    })),
    resolveOpen: vi.fn(async () => 2),
    resolveManyOpen: vi.fn(async () => 3),
    resolveOpenForClient: vi.fn(async () => 4),
    list: vi.fn(async (): Promise<Notice[]> => []),
    countUnread: vi.fn(async () => 0),
    markRead: vi.fn(async () => true),
    markAllRead: vi.fn(async () => 3),
    clientsByIds: vi.fn(async () => new Map()),
  };
  const recipientsOf = vi.fn(async () => recipients);
  const mail = { afterRaise: vi.fn(async () => undefined) };
  const service = new NoticesService(
    prisma,
    repository as unknown as NoticesRepository,
    fixedClock,
    recipientsOf,
    mail as unknown as NoticeMailSender,
  );
  return { service, repository, recipientsOf, mail, db, tx };
}

describe('NoticesService', () => {
  describe('raise', () => {
    it('upserts one open notice for each recipient in the transaction of the caller', async () => {
      const { service, repository, recipientsOf, tx } = setup([OWNER, SECOND_OWNER]);

      const raised = await service.raise(tx, TENANT, 'ANAMNESIS_SUBMITTED', SUBJECT);

      expect(recipientsOf).toHaveBeenCalledWith(tx, TENANT);
      expect(repository.upsertOpen).toHaveBeenCalledTimes(2);
      for (const userId of [OWNER, SECOND_OWNER]) {
        expect(repository.upsertOpen).toHaveBeenCalledWith(
          tx,
          expect.objectContaining({
            tenantId: TENANT,
            userId,
            type: 'ANAMNESIS_SUBMITTED',
            subject: SUBJECT,
            now: NOW,
          }),
        );
      }
      expect(raised.map((r) => [r.userId, r.created])).toEqual([
        [OWNER, true],
        [SECOND_OWNER, true],
      ]);
    });

    it('gives created false when the event joins an open notice', async () => {
      const { service, repository, tx } = setup();
      repository.upsertOpen.mockResolvedValueOnce({ noticeId: NOTICE, created: false });
      await expect(service.raise(tx, TENANT, 'ANAMNESIS_SUBMITTED', SUBJECT)).resolves.toEqual([
        {
          tenantId: TENANT,
          type: 'ANAMNESIS_SUBMITTED',
          noticeId: NOTICE,
          userId: OWNER,
          created: false,
        },
      ]);
    });

    it('AV-A2: does not queue the e-mail while the transaction of the caller is open', async () => {
      const { service, mail, tx } = setup();
      await service.raise(tx, TENANT, 'QUOTA_100', { subjectKey: 'band:100:2026-12' });
      expect(mail.afterRaise).not.toHaveBeenCalled();
    });

    it('afterCommit gives the raised notices to the e-mail sender', async () => {
      const { service, mail, tx } = setup();
      const raised = await service.raise(tx, TENANT, 'QUOTA_100', {
        subjectKey: 'band:100:2026-12',
      });
      await service.afterCommit(raised);
      expect(mail.afterRaise).toHaveBeenCalledWith(raised);
    });

    it('writes nothing and returns an empty list when the tenant has no recipient', async () => {
      const { service, repository, tx } = setup([]);
      await expect(
        service.raise(tx, TENANT, 'QUOTA_80', { subjectKey: 'band:80:2026-12' }),
      ).resolves.toEqual([]);
      expect(repository.upsertOpen).not.toHaveBeenCalled();
    });

    it('refuses an empty subject key (a defect of the caller)', async () => {
      const { service, tx } = setup();
      await expect(service.raise(tx, TENANT, 'QUOTA_80', { subjectKey: '' })).rejects.toThrow(
        /subject key/i,
      );
    });
  });

  it('resolve closes the open notices in the transaction of the caller and returns the count', async () => {
    const { service, repository, tx } = setup();
    await expect(
      service.resolve(tx, TENANT, 'MEDICAL_CLEARANCE', `anamnesis:${ANAMNESIS}`),
    ).resolves.toBe(2);
    expect(repository.resolveOpen).toHaveBeenCalledWith(tx, {
      tenantId: TENANT,
      type: 'MEDICAL_CLEARANCE',
      subjectKey: `anamnesis:${ANAMNESIS}`,
      now: NOW,
    });
  });

  it('resolveForClient closes the open notices of all types of the client (AV-A1)', async () => {
    const { service, repository, tx } = setup();
    await expect(service.resolveForClient(tx, TENANT, CLIENT)).resolves.toBe(4);
    expect(repository.resolveOpenForClient).toHaveBeenCalledWith(tx, {
      tenantId: TENANT,
      clientId: CLIENT,
      now: NOW,
    });
  });

  describe('resolveMany', () => {
    it('closes the open notices of the types and subjects with one statement in the transaction of the caller', async () => {
      const { service, repository, tx } = setup();
      const keys = [`anamnesis:${ANAMNESIS}`, `anamnesis:${OTHER_CLIENT}`];
      await expect(
        service.resolveMany(tx, TENANT, ['ANAMNESIS_SUBMITTED', 'MEDICAL_CLEARANCE'], keys),
      ).resolves.toBe(3);
      expect(repository.resolveManyOpen).toHaveBeenCalledTimes(1);
      expect(repository.resolveManyOpen).toHaveBeenCalledWith(tx, {
        tenantId: TENANT,
        types: ['ANAMNESIS_SUBMITTED', 'MEDICAL_CLEARANCE'],
        subjectKeys: keys,
        now: NOW,
      });
    });

    it('sends no statement when there is no subject key or no type', async () => {
      const { service, repository, tx } = setup();
      await expect(service.resolveMany(tx, TENANT, ['ANAMNESIS_EXPIRED'], [])).resolves.toBe(0);
      await expect(service.resolveMany(tx, TENANT, [], ['anamnesis:x'])).resolves.toBe(0);
      expect(repository.resolveManyOpen).not.toHaveBeenCalled();
    });
  });

  describe('markRead and markAllRead', () => {
    it('marks only a notice of the caller', async () => {
      const { service, repository, db } = setup();
      await service.markRead(owner, NOTICE);
      expect(repository.markRead).toHaveBeenCalledWith(db, {
        tenantId: TENANT,
        userId: OWNER,
        id: NOTICE,
        now: NOW,
      });
    });

    it('gives 404 for an unknown id or a notice of another user (no leak)', async () => {
      const { service, repository } = setup();
      repository.markRead.mockResolvedValueOnce(false);
      await expect(service.markRead(owner, NOTICE)).rejects.toBeInstanceOf(NotFoundError);
    });

    it('marks all the notices of the caller', async () => {
      const { service, repository, db } = setup();
      await service.markAllRead(owner);
      expect(repository.markAllRead).toHaveBeenCalledWith(db, {
        tenantId: TENANT,
        userId: OWNER,
        now: NOW,
      });
    });
  });

  it('count gives the unread notices of the caller', async () => {
    const { service, repository, db } = setup();
    repository.countUnread.mockResolvedValueOnce(4);
    await expect(service.count(owner)).resolves.toEqual({ unread: 4 });
    expect(repository.countUnread).toHaveBeenCalledWith(db, OWNER);
  });

  describe('list', () => {
    it('reads the client names of the page in one batched call (no N+1)', async () => {
      const { service, repository, tx } = setup();
      const ids = [1, 2, 3].map((n) => `6f1c2e3a-5b7d-4c8e-9f0a-00000000000${n}`);
      repository.list.mockResolvedValueOnce([
        noticeRow({ id: ids[0]!, clientId: CLIENT }),
        noticeRow({ id: ids[1]!, clientId: OTHER_CLIENT }),
        noticeRow({ id: ids[2]!, clientId: CLIENT }),
        noticeRow({ id: NOTICE, clientId: null }),
      ]);
      repository.clientsByIds.mockResolvedValueOnce(
        new Map([
          [CLIENT, { name: 'Ana', deletedAt: null, anonymizedAt: null }],
          [OTHER_CLIENT, { name: 'Anonimo', deletedAt: NOW, anonymizedAt: NOW }],
        ]),
      );

      const page = await service.list(owner, { tab: 'all', limit: 3 });

      expect(repository.list).toHaveBeenCalledWith(tx, {
        userId: OWNER,
        tab: 'all',
        after: undefined,
        limit: 3,
      });
      expect(repository.clientsByIds).toHaveBeenCalledTimes(1);
      expect(repository.clientsByIds).toHaveBeenCalledWith(tx, [CLIENT, OTHER_CLIENT]);
      expect(page.items.map((n) => n.clientName)).toEqual(['Ana', null, 'Ana']);
      expect(page.nextCursor).toBe(NOTICE_CURSOR.encode({ updatedAt: NOW, id: ids[2]! }));
    });

    it('decodes the cursor and gives no next cursor on the last page', async () => {
      const { service, repository, tx } = setup();
      repository.list.mockResolvedValueOnce([noticeRow({ clientId: null })]);
      const cursor = NOTICE_CURSOR.encode({ updatedAt: NOW, id: NOTICE });
      const page = await service.list(owner, { tab: 'unread', limit: 20, cursor });
      expect(repository.list).toHaveBeenCalledWith(tx, {
        userId: OWNER,
        tab: 'unread',
        after: { updatedAt: NOW, id: NOTICE },
        limit: 20,
      });
      expect(repository.clientsByIds).toHaveBeenCalledWith(tx, []);
      expect(page.nextCursor).toBeNull();
    });
  });
});
