import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import type { ClientsRepository } from '../clients/clients.repository';
import { Clock } from '../common/clock';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../common/errors/domain-error';
import { Prisma } from '../generated/prisma/client';
import type { ServicePlan } from '../generated/prisma/client';
import { ClientServicePlansService } from './client-service-plans.service';
import { ServicePlanPolicy } from './service-plan.policy';
import type { ClientPlanRow } from './service-plans.mapper';
import type { ServicePlansRepository } from './service-plans.repository';
import {
  CLIENT,
  NOW,
  OTHER_TRAINER,
  PLAN,
  TRAINER,
  fakePrisma,
  periodRow,
  planRow,
  trainer,
} from './__tests__/fixtures';

const OTHER_PLAN = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f11';

class FixedClock extends Clock {
  constructor(private readonly at: Date) {
    super();
  }
  override now(): Date {
    return this.at;
  }
}

function setup(options: { owner?: string; now?: Date } = {}) {
  const { prisma, tx } = fakePrisma();
  const repository = {
    findForShare: vi.fn(async (): Promise<ServicePlan | null> =>
      planRow({ id: OTHER_PLAN, priceCents: 50_000, period: 'QUARTERLY' }),
    ),
    findCurrent: vi.fn(async (): Promise<ClientPlanRow | null> => periodRow()),
    endPeriod: vi.fn(async () => true),
    insertPeriod: vi.fn(async () => periodRow({ id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f21' })),
    periodsOf: vi.fn(async () => [periodRow()]),
  };
  const clients = {
    findRefOrThrow: vi.fn(async () => ({ id: CLIENT, trainerId: options.owner ?? TRAINER })),
  };
  const audit = { record: vi.fn(async () => ({ id: 'audit' })) };
  const service = new ClientServicePlansService(
    prisma,
    repository as unknown as ServicePlansRepository,
    clients as unknown as ClientsRepository,
    new ServicePlanPolicy(),
    audit as unknown as AuditService,
    new FixedClock(options.now ?? NOW),
  );
  return { service, repository, clients, audit, tx };
}

describe('ClientServicePlansService', () => {
  describe('assign (RN45, RN46)', () => {
    it('ends the current plan on the start and copies the price and the period of the plan', async () => {
      const { service, repository, audit, tx } = setup();
      await service.assign(trainer, CLIENT, { planId: OTHER_PLAN, startsOn: '2026-10-15' });
      expect(repository.endPeriod).toHaveBeenCalledWith(
        tx,
        periodRow().id,
        new Date('2026-10-15T00:00:00.000Z'),
      );
      expect(repository.insertPeriod).toHaveBeenCalledWith(tx, {
        tenantId: trainer.tenantId,
        clientId: CLIENT,
        planId: OTHER_PLAN,
        priceCents: 50_000,
        period: 'QUARTERLY',
        startsOn: new Date('2026-10-15T00:00:00.000Z'),
        assignedById: TRAINER,
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'client.service-plan.assign', targetId: CLIENT }),
        tx,
      );
    });

    it('starts today in America/Sao_Paulo when `startsOn` is absent', async () => {
      // 01:00 UTC on 2026-10-19 is still 2026-10-18 in Sao Paulo.
      const { service, repository } = setup({ now: new Date('2026-10-19T01:00:00.000Z') });
      repository.findCurrent.mockResolvedValueOnce(null);
      await service.assign(trainer, CLIENT, { planId: OTHER_PLAN });
      expect(repository.endPeriod).not.toHaveBeenCalled();
      expect(repository.insertPeriod).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ startsOn: new Date('2026-10-18T00:00:00.000Z') }),
      );
    });

    it('refuses a start after today in America/Sao_Paulo (P2-A1) and changes nothing', async () => {
      // 01:00 UTC on 2026-10-19 is still 2026-10-18 in Sao Paulo, so 2026-10-19 is in the future.
      const { service, repository, audit } = setup({ now: new Date('2026-10-19T01:00:00.000Z') });
      await expect(
        service.assign(trainer, CLIENT, { planId: OTHER_PLAN, startsOn: '2026-10-19' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
      expect(repository.endPeriod).not.toHaveBeenCalled();
      expect(repository.insertPeriod).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('refuses a new date for the same plan with the same copies (P2-A6)', async () => {
      const { service, repository } = setup();
      repository.findForShare.mockResolvedValueOnce(planRow());
      await expect(
        service.assign(trainer, CLIENT, { planId: PLAN, startsOn: '2026-10-01' }),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(repository.endPeriod).not.toHaveBeenCalled();
      expect(repository.insertPeriod).not.toHaveBeenCalled();
    });

    it('reads the plan with a share lock in the transaction (P2-A7, RN46)', async () => {
      const { service, repository, tx } = setup();
      await service.assign(trainer, CLIENT, { planId: OTHER_PLAN });
      expect(repository.findForShare).toHaveBeenCalledWith(tx, OTHER_PLAN);
    });

    it('refuses an inactive plan with 409 SERVICE_PLAN_INACTIVE and changes nothing', async () => {
      const { service, repository } = setup();
      repository.findForShare.mockResolvedValueOnce(planRow({ id: OTHER_PLAN, active: false }));
      await expect(service.assign(trainer, CLIENT, { planId: OTHER_PLAN })).rejects.toMatchObject({
        code: 'SERVICE_PLAN_INACTIVE',
        status: 409,
      });
      expect(repository.endPeriod).not.toHaveBeenCalled();
      expect(repository.insertPeriod).not.toHaveBeenCalled();
    });

    it('answers 404 for a plan that the tenant does not have', async () => {
      const { service, repository } = setup();
      repository.findForShare.mockResolvedValueOnce(null);
      await expect(service.assign(trainer, CLIENT, { planId: OTHER_PLAN })).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });

    it('refuses a start before the start of the current plan (400)', async () => {
      const { service, repository } = setup();
      await expect(
        service.assign(trainer, CLIENT, { planId: OTHER_PLAN, startsOn: '2026-08-31' }),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(repository.insertPeriod).not.toHaveBeenCalled();
    });

    it('changes nothing for the same plan with the same copies', async () => {
      const { service, repository, audit } = setup();
      repository.findForShare.mockResolvedValueOnce(planRow());
      const history = await service.assign(trainer, CLIENT, { planId: PLAN });
      expect(history.current?.planId).toBe(PLAN);
      expect(repository.insertPeriod).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('refuses the client of a colleague (403) before it reads the plan', async () => {
      const { service, repository } = setup({ owner: OTHER_TRAINER });
      await expect(service.assign(trainer, CLIENT, { planId: OTHER_PLAN })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      expect(repository.findForShare).not.toHaveBeenCalled();
    });

    it('maps the unique violation of the current plan index to 409 CONFLICT', async () => {
      const { service, repository } = setup();
      repository.insertPeriod.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: '7' }),
      );
      await expect(service.assign(trainer, CLIENT, { planId: OTHER_PLAN })).rejects.toMatchObject({
        code: 'CONFLICT',
        status: 409,
      });
    });

    it('answers 409 CONFLICT when a parallel request ended the current plan first', async () => {
      const { service, repository } = setup();
      repository.endPeriod.mockResolvedValueOnce(false);
      await expect(service.assign(trainer, CLIENT, { planId: OTHER_PLAN })).rejects.toBeInstanceOf(
        ConflictError,
      );
      expect(repository.insertPeriod).not.toHaveBeenCalled();
    });
  });

  describe('end', () => {
    it('ends the current plan today and writes the audit row', async () => {
      const { service, repository, audit, tx } = setup();
      await service.end(trainer, CLIENT);
      expect(repository.endPeriod).toHaveBeenCalledWith(
        tx,
        periodRow().id,
        new Date('2026-10-18T00:00:00.000Z'),
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'client.service-plan.end', targetId: CLIENT }),
        tx,
      );
    });

    it('answers 404 when the client has no current plan', async () => {
      const { service, repository } = setup();
      repository.findCurrent.mockResolvedValueOnce(null);
      await expect(service.end(trainer, CLIENT)).rejects.toBeInstanceOf(NotFoundError);
    });

    it('refuses the client of a colleague (403)', async () => {
      const { service, repository } = setup({ owner: OTHER_TRAINER });
      await expect(service.end(trainer, CLIENT)).rejects.toBeInstanceOf(ForbiddenError);
      expect(repository.endPeriod).not.toHaveBeenCalled();
    });
  });

  describe('history', () => {
    it('refuses the client of a colleague (403)', async () => {
      const { service } = setup({ owner: OTHER_TRAINER });
      await expect(service.history(trainer, CLIENT)).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('reads the periods newest first', async () => {
      const { service, repository } = setup();
      const history = await service.history(trainer, CLIENT);
      expect(repository.periodsOf).toHaveBeenCalledWith(expect.anything(), CLIENT, 'newest');
      expect(history.current?.startsOn).toBe('2026-09-01');
    });
  });
});
