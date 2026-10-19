import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import { NAME_ID_CURSOR } from '../common/pagination/keyset-cursor';
import { ConflictError, NotFoundError } from '../common/errors/domain-error';
import { Prisma } from '../generated/prisma/client';
import type { ServicePlan } from '../generated/prisma/client';
import type { ServicePlansRepository } from './service-plans.repository';
import { ServicePlansService } from './service-plans.service';
import { PLAN, fakePrisma, planRow, trainer } from './__tests__/fixtures';

const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError(code, { code, clientVersion: '7' });

function setup() {
  const { prisma, tx } = fakePrisma();
  const repository = {
    list: vi.fn(),
    findById: vi.fn(async (): Promise<ServicePlan | null> => planRow()),
    activeClientCounts: vi.fn(async () => new Map<string, number>()),
    isInUse: vi.fn(async () => false),
    create: vi.fn(async () => planRow()),
    updateVersioned: vi.fn(async () => true),
    delete: vi.fn(async () => undefined),
  };
  const audit = { record: vi.fn(async () => ({ id: 'audit' })) };
  const service = new ServicePlansService(
    prisma,
    repository as unknown as ServicePlansRepository,
    audit as unknown as AuditService,
  );
  return { service, repository, audit, tx };
}

describe('ServicePlansService', () => {
  describe('list', () => {
    it('counts the active clients of the whole page in one grouped call (no N+1)', async () => {
      const { service, repository } = setup();
      const ids = [1, 2, 3].map((n) => `6f1c2e3a-5b7d-4c8e-9f0a-00000000000${n}`);
      repository.list.mockResolvedValueOnce(
        ids.map((id, i) => planRow({ id, name: `Plano ${String(i)}` })),
      );
      repository.activeClientCounts.mockResolvedValueOnce(new Map([[ids[0]!, 4]]));

      const page = await service.list(trainer, { limit: 2, includeInactive: false });

      expect(repository.activeClientCounts).toHaveBeenCalledTimes(1);
      expect(repository.activeClientCounts).toHaveBeenCalledWith(expect.anything(), [
        ids[0],
        ids[1],
      ]);
      expect(page.items.map((p) => p.activeClients)).toEqual([4, 0]);
      expect(page.nextCursor).toBe(NAME_ID_CURSOR.encode({ name: 'Plano 1', id: ids[1]! }));
    });

    it('gives no cursor on the last page', async () => {
      const { service, repository } = setup();
      repository.list.mockResolvedValueOnce([planRow()]);
      const page = await service.list(trainer, { limit: 20, includeInactive: true });
      expect(page.nextCursor).toBeNull();
      expect(repository.list).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ includeInactive: true, limit: 20 }),
      );
    });
  });

  describe('create (RN44)', () => {
    it('writes the audit row in the transaction of the insert', async () => {
      const { service, repository, audit, tx } = setup();
      const created = await service.create(trainer, {
        name: 'Consultoria mensal',
        priceCents: 30_000,
        period: 'MONTHLY',
      });
      expect(created.activeClients).toBe(0);
      expect(repository.create).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ description: null, createdById: trainer.userId }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'service-plan.create', targetId: PLAN }),
        tx,
      );
    });

    it('maps the unique violation of the name to 409 CONFLICT', async () => {
      const { service, repository } = setup();
      repository.create.mockRejectedValueOnce(prismaError('P2002'));
      const attempt = service.create(trainer, { name: 'X1', priceCents: 0, period: 'MONTHLY' });
      await expect(attempt).rejects.toBeInstanceOf(ConflictError);
      await expect(attempt).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });
    });

    it('lets an unexpected database error pass unchanged', async () => {
      const { service, repository } = setup();
      const failure = prismaError('P1001');
      repository.create.mockRejectedValueOnce(failure);
      await expect(
        service.create(trainer, { name: 'X1', priceCents: 0, period: 'MONTHLY' }),
      ).rejects.toBe(failure);
    });
  });

  describe('update', () => {
    it('answers 404 for an unknown plan', async () => {
      const { service, repository } = setup();
      repository.findById.mockResolvedValueOnce(null);
      await expect(service.update(trainer, PLAN, { version: 1 })).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });

    it('answers 409 VERSION_CONFLICT for a stale version and writes no audit row', async () => {
      const { service, repository, audit } = setup();
      repository.updateVersioned.mockResolvedValueOnce(false);
      await expect(
        service.update(trainer, PLAN, { version: 1, name: 'Novo' }),
      ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('records a deactivation as the audit reason', async () => {
      const { service, audit, repository } = setup();
      repository.findById
        .mockResolvedValueOnce(planRow())
        .mockResolvedValueOnce(planRow({ active: false, version: 2 }));
      const updated = await service.update(trainer, PLAN, { version: 1, active: false });
      expect(updated).toMatchObject({ active: false, version: 2 });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'service-plan.update', reason: 'active:false' }),
        expect.anything(),
      );
      expect(repository.updateVersioned).toHaveBeenCalledWith(expect.anything(), PLAN, 1, {
        active: false,
      });
    });

    it('maps a rename to a taken name to 409 CONFLICT', async () => {
      const { service, repository } = setup();
      repository.updateVersioned.mockRejectedValueOnce(prismaError('P2002'));
      await expect(
        service.update(trainer, PLAN, { version: 1, name: 'Outro' }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
    });
  });

  describe('remove (RN46)', () => {
    it('refuses a plan that a client plan uses with 409 SERVICE_PLAN_IN_USE', async () => {
      const { service, repository, audit } = setup();
      repository.isInUse.mockResolvedValueOnce(true);
      await expect(service.remove(trainer, PLAN)).rejects.toMatchObject({
        code: 'SERVICE_PLAN_IN_USE',
        status: 409,
      });
      expect(repository.delete).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('maps the RESTRICT foreign key (a parallel assignment) to 409 SERVICE_PLAN_IN_USE', async () => {
      const { service, repository } = setup();
      repository.delete.mockRejectedValueOnce(prismaError('P2003'));
      await expect(service.remove(trainer, PLAN)).rejects.toMatchObject({
        code: 'SERVICE_PLAN_IN_USE',
      });
    });

    it('deletes an unused plan and writes the audit row', async () => {
      const { service, repository, audit, tx } = setup();
      await service.remove(trainer, PLAN);
      expect(repository.delete).toHaveBeenCalledWith(tx, PLAN);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'service-plan.delete', targetId: PLAN }),
        tx,
      );
    });

    it('answers 404 for an unknown plan', async () => {
      const { service, repository } = setup();
      repository.findById.mockResolvedValueOnce(null);
      await expect(service.remove(trainer, PLAN)).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});
