import { Injectable } from '@nestjs/common';
import type {
  AssignClientServicePlanRequest,
  ClientServicePlanHistory,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import { tenantOf } from '../authz/principal';
import type { UserPrincipal } from '../authz/principal';
import { ClientsRepository } from '../clients/clients.repository';
import type { ClientRef } from '../clients/clients.repository';
import { fromIsoDate, toIsoDate } from '../clients/clients.mapper';
import { Clock } from '../common/clock';
import { ConflictError, NotFoundError } from '../common/errors/domain-error';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { planAssignment, todayIn } from './plan-rules';
import type { CurrentPeriod } from './plan-rules';
import { ServicePlanPolicy } from './service-plan.policy';
import { toClientServicePlanHistory } from './service-plans.mapper';
import type { ClientPlanRow } from './service-plans.mapper';
import { ServicePlansRepository } from './service-plans.repository';
import { countDbConflict, isUniqueViolation } from './support';

const PARALLEL_CHANGE =
  'The plan of the client changed in a parallel request. Reload and try again.';

/**
 * The plan of one client (section 16.1, RN45 to RN47): `GET`, `PUT`, and `DELETE
 * /v1/clients/:id/service-plan`. Every route applies the client ownership rule through
 * `ServicePlanPolicy`. There are no payments and no charges, and the client page does not show the plan.
 */
@Injectable()
export class ClientServicePlansService {
  private readonly logger = getLogger('service-plans.client');

  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: ServicePlansRepository,
    private readonly clients: ClientsRepository,
    private readonly policy: ServicePlanPolicy,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** The current plan and the ended periods, newest first. */
  async history(user: UserPrincipal, clientId: string): Promise<ClientServicePlanHistory> {
    const db = this.prisma.forTenant(tenantOf(user));
    return db.$transaction(async (tx) => {
      this.policy.requireClientPlanRead(user, await this.clients.findRefOrThrow(tx, clientId));
      return this.historyOf(tx, clientId);
    });
  }

  /**
   * RN45 in ONE transaction: refuse an inactive plan, refuse a start after today or before the start of the
   * current plan, end the current plan on `startsOn`, and insert the new period with copies of the price and
   * the period. The plan row has a share lock (`FOR SHARE`), so a parallel deactivation cannot commit
   * between the `active` check and the insert (RN46, P2-A7).
   * Two parallel requests cannot both win: the loser gets 409 `CONFLICT` (a stale end, or the unique
   * violation of the partial index `client_service_plans_current_key`).
   */
  async assign(
    user: UserPrincipal,
    clientId: string,
    input: AssignClientServicePlanRequest,
  ): Promise<ClientServicePlanHistory> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    try {
      return await db.$transaction((tx) => this.assignInTx(tx, user, clientId, input));
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      countDbConflict('parallel-assign');
      this.logger.warn(
        { tenantId, clientId, err: error },
        'client plan refused by the unique index of the current plan',
      );
      throw new ConflictError(PARALLEL_CHANGE, 'CONFLICT');
    }
  }

  private async assignInTx(
    tx: TenantTx,
    user: UserPrincipal,
    clientId: string,
    input: AssignClientServicePlanRequest,
  ): Promise<ClientServicePlanHistory> {
    const client = await this.clients.findRefOrThrow(tx, clientId);
    this.policy.requireClientPlanWrite(user, client);
    const plan = await this.repository.findForShare(tx, input.planId);
    if (!plan) throw new NotFoundError('Service plan not found');
    if (!plan.active)
      throw new ConflictError(
        'The service plan is inactive. Activate it first.',
        'SERVICE_PLAN_INACTIVE',
      );
    const current = await this.repository.findCurrent(tx, clientId);
    const today = todayIn(this.clock.now());
    const decision = planAssignment(current && periodOf(current), plan, input.startsOn, today);
    if (decision.kind === 'unchanged') return this.historyOf(tx, clientId);
    if (current && decision.endCurrentOn)
      await this.endOrConflict(tx, current, decision.endCurrentOn);
    const inserted = await this.repository.insertPeriod(tx, {
      tenantId: tenantOf(user),
      clientId,
      planId: plan.id,
      priceCents: plan.priceCents,
      period: plan.period,
      startsOn: dateOf(decision.startsOn),
      assignedById: user.userId,
    });
    const ended = current ? `;ended:${current.id}` : '';
    await this.recordAudit(tx, user, client, 'client.service-plan.assign', {
      reason: `plan:${plan.id};period:${inserted.id}${ended}`,
    });
    return this.historyOf(tx, clientId);
  }

  /** Ends the current plan today (`America/Sao_Paulo`). 404 when the client has no current plan. */
  async end(user: UserPrincipal, clientId: string): Promise<ClientServicePlanHistory> {
    const db = this.prisma.forTenant(tenantOf(user));
    return db.$transaction(async (tx) => {
      const client = await this.clients.findRefOrThrow(tx, clientId);
      this.policy.requireClientPlanWrite(user, client);
      const current = await this.repository.findCurrent(tx, clientId);
      if (!current) throw new NotFoundError('The client has no current service plan');
      // A period never starts after today (P2-A1), so today is never before its start.
      await this.endOrConflict(tx, current, todayIn(this.clock.now()));
      await this.recordAudit(tx, user, client, 'client.service-plan.end', {
        reason: `plan:${current.planId};period:${current.id}`,
      });
      return this.historyOf(tx, clientId);
    });
  }

  private async endOrConflict(tx: TenantTx, current: ClientPlanRow, endsOn: string): Promise<void> {
    if (await this.repository.endPeriod(tx, current.id, dateOf(endsOn))) return;
    this.logger.warn(
      { tenantId: current.tenantId, clientId: current.clientId, periodId: current.id },
      'client plan ended by a parallel request',
    );
    throw new ConflictError(PARALLEL_CHANGE, 'CONFLICT');
  }

  private async historyOf(tx: TenantTx, clientId: string): Promise<ClientServicePlanHistory> {
    return toClientServicePlanHistory(await this.repository.periodsOf(tx, clientId, 'newest'));
  }

  private async recordAudit(
    tx: TenantTx,
    user: UserPrincipal,
    client: ClientRef,
    action: string,
    details: { reason: string },
  ): Promise<void> {
    await this.audit.record(
      {
        tenantId: tenantOf(user),
        actorType: 'USER',
        actorId: user.userId,
        action,
        targetId: client.id,
        reason: details.reason,
      },
      tx,
    );
  }
}

function periodOf(row: ClientPlanRow): CurrentPeriod {
  const startsOn = toIsoDate(row.startsOn);
  if (!startsOn) throw new Error(`Client plan ${row.id} has no start date`);
  return { planId: row.planId, priceCents: row.priceCents, period: row.period, startsOn };
}

function dateOf(isoDate: string): Date {
  const date = fromIsoDate(isoDate);
  if (!date) throw new Error(`Invalid ISO date ${isoDate}`);
  return date;
}
