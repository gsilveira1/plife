import { Injectable } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import type {
  ChangeModalityRequest,
  Client as ClientDto,
  ClientExport,
  ClientPage,
  ClientServicePlan,
  CreateClientRequest,
  ListClientsQuery,
  ModalityChange,
  Plan,
  UpdateClientRequest,
  UpdateEntitlementsRequest,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import { PolicyService } from '../authz/policies';
import { tenantOf } from '../authz/principal';
import type { UserPrincipal } from '../authz/principal';
import { Clock } from '../common/clock';
import { PlatformConfigService } from '../common/platform-config.service';
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../common/errors/domain-error';
import { NAME_ID_CURSOR, keysetPage } from '../common/pagination/keyset-cursor';
import { PasswordService } from '../crypto/password.service';
import type { Prisma } from '../generated/prisma/client';
import { MagicLinksService } from '../magic-links/magic-links.service';
import { NoticesService } from '../notices/notices.service';
import { ObjectStoragePort } from '../media/object-storage.port';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantPrisma, TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { ClientExportRegistry } from './client-export';
import { ClientPurgeRegistry } from './client-purge';
import { clientUpdateAuditReason } from './client-update-audit';
import {
  fromIsoDate,
  toClientDto,
  toClientSummary,
  toConsentRecord,
  toModalityChangeDto,
} from './clients.mapper';
import type { ClientRow } from './clients.mapper';
import { ClientsRepository } from './clients.repository';
import { canActivateClient } from './plan-limit';
import { listScope } from './visibility';

/** Placeholder name of an anonymized client (section 9). */
export const ANONYMIZED_NAME = 'Cliente removido';
/** Days a soft-deleted client keeps its personal data before the anonymization script runs. */
export const DEFAULT_RETENTION_DAYS = 30;

const ENTITLEMENT_FEATURES = ['POSTURE_ASSESSMENT', 'SKINFOLD_ASSESSMENT'] as const;

/** Actor of the audit rows that the retention job writes. */
const ANONYMIZE_ACTOR = 'anonymize-deleted-clients';

const meter = metrics.getMeter('personallife-api');
const anonymizeFailureCounter = meter.createCounter('personallife.client_anonymize.failures', {
  description: 'Client anonymizations that stopped before the commit',
});
const mediaDeleteFailureCounter = meter.createCounter(
  'personallife.client_anonymize.media_delete_failures',
  { description: 'Posture photos that the anonymization could not delete after the commit' },
);

/** Thrown when a module has no purger. Nothing changes, so the job can try again after the fix. */
export class ClientPurgeIncompleteError extends Error {
  constructor(readonly missingSections: readonly string[]) {
    super(`No client data purger for: ${missingSections.join(', ')}`);
    this.name = 'ClientPurgeIncompleteError';
  }
}

/** Clients module (phase 1, RN23 to RN30, RN36, RN37, section 9). */
@Injectable()
export class ClientsService {
  private readonly logger = getLogger('clients');

  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: ClientsRepository,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly policies: PolicyService,
    private readonly clock: Clock,
    private readonly links: MagicLinksService,
    private readonly exports: ClientExportRegistry,
    private readonly purgers: ClientPurgeRegistry,
    private readonly storage: ObjectStoragePort,
    private readonly platformConfig: PlatformConfigService,
    private readonly notices: NoticesService,
  ) {}

  // ---------------------------------------------------------------------------
  // CRUD
  // ---------------------------------------------------------------------------

  /** RN23, RN24, RN29, RN36: creates the client, the first modality row, and the two disabled entitlements. */
  async create(user: UserPrincipal, input: CreateClientRequest): Promise<ClientDto> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    const trainerId = input.trainerId ?? user.userId;
    if (trainerId !== user.userId) await this.assertCanAssignTrainer(user, db, trainerId);
    const pinHash = input.pin ? await this.passwords.hash(input.pin) : null;
    const now = this.clock.now();

    const row = await db.$transaction(async (tx) => {
      await this.assertCanActivate(tx, tenantId);
      const created = await tx.client.create({
        data: {
          tenantId,
          trainerId,
          name: input.name,
          phone: input.phone ?? null,
          birthDate: fromIsoDate(input.birthDate) ?? null,
          sex: input.sex ?? null,
          goal: input.goal ?? null,
          modality: input.modality,
          pinHash,
          entitlements: {
            create: ENTITLEMENT_FEATURES.map((feature) => ({
              tenantId,
              feature,
              enabled: false,
              changedBy: user.userId,
              changedAt: now,
            })),
          },
          modalityHistory: {
            create: {
              tenantId,
              from: null,
              to: input.modality,
              changedBy: user.userId,
              changedAt: now,
            },
          },
        },
        select: { id: true },
      });
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'client.create',
          targetId: created.id,
        },
        tx,
      );
      return this.repository.findByIdOrThrow(tx, created.id);
    });
    return toClientDto(row);
  }

  async list(user: UserPrincipal, query: ListClientsQuery): Promise<ClientPage> {
    const db = this.prisma.forTenant(tenantOf(user));
    const scope = listScope(user, query.trainerId);
    if (scope.empty) return { items: [], nextCursor: null };
    const rows = await this.repository.list(db, {
      q: query.q,
      status: query.status,
      modality: query.modality,
      trainerId: scope.trainerId,
      after: query.cursor ? NAME_ID_CURSOR.decode(query.cursor) : undefined,
      limit: query.limit,
    });
    const page = keysetPage(rows, query.limit, (last) =>
      NAME_ID_CURSOR.encode({ name: last.name, id: last.id }),
    );
    return { items: page.items.map(toClientSummary), nextCursor: page.nextCursor };
  }

  async get(user: UserPrincipal, id: string): Promise<ClientDto> {
    const db = this.prisma.forTenant(tenantOf(user));
    const row = await this.repository.findByIdOrThrow(db, id);
    this.policies.requireClientRead(user, row);
    return toClientDto(row);
  }

  /** Optimistic concurrency on `version`; a reactivation applies RN36 inside the transaction. */
  async update(user: UserPrincipal, id: string, input: UpdateClientRequest): Promise<ClientDto> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    const existing = await this.repository.findByIdOrThrow(db, id);
    this.policies.requireClientWrite(user, existing);
    if (input.trainerId !== undefined && input.trainerId !== existing.trainerId) {
      await this.assertCanAssignTrainer(user, db, input.trainerId);
    }
    const data = this.updateData(input);
    const activating = input.status === 'ACTIVE' && existing.status !== 'ACTIVE';

    const row = await db.$transaction(async (tx) => {
      if (activating) await this.assertCanActivate(tx, tenantId);
      const result = await tx.client.updateMany({
        where: { id, version: input.version, deletedAt: null },
        data: { ...data, version: { increment: 1 } },
      });
      if (result.count === 0) {
        throw new ConflictError(
          'The client was changed by another request. Reload and try again.',
          'VERSION_CONFLICT',
        );
      }
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'client.update',
          targetId: id,
          reason: clientUpdateAuditReason(existing, input),
        },
        tx,
      );
      return this.repository.findByIdOrThrow(tx, id);
    });
    return toClientDto(row);
  }

  // ---------------------------------------------------------------------------
  // Modality (RN23, RN24)
  // ---------------------------------------------------------------------------

  /** Writes one history row for each change. The same modality is a no-op. */
  async changeModality(
    user: UserPrincipal,
    id: string,
    input: ChangeModalityRequest,
  ): Promise<ClientDto> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    const existing = await this.repository.findByIdOrThrow(db, id);
    this.policies.requireClientWrite(user, existing);
    if (existing.modality === input.modality) return toClientDto(existing);
    const now = this.clock.now();
    const row = await db.$transaction(async (tx) => {
      await tx.client.update({
        where: { id },
        data: { modality: input.modality, version: { increment: 1 } },
      });
      await tx.clientModalityChange.create({
        data: {
          tenantId,
          clientId: id,
          from: existing.modality,
          to: input.modality,
          changedBy: user.userId,
          changedAt: now,
        },
      });
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'client.modality.change',
          targetId: id,
          reason: `${existing.modality}->${input.modality}`,
        },
        tx,
      );
      return this.repository.findByIdOrThrow(tx, id);
    });
    return toClientDto(row);
  }

  async modalityHistory(user: UserPrincipal, id: string): Promise<ModalityChange[]> {
    const db = this.prisma.forTenant(tenantOf(user));
    const existing = await this.repository.findByIdOrThrow(db, id);
    this.policies.requireClientRead(user, existing);
    const rows = await db.clientModalityChange.findMany({
      where: { clientId: id },
      orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toModalityChangeDto);
  }

  // ---------------------------------------------------------------------------
  // Entitlements (RN29, RN30)
  // ---------------------------------------------------------------------------

  /** Upserts the given flags. Past assessments are never touched (RN30). */
  async updateEntitlements(
    user: UserPrincipal,
    id: string,
    input: UpdateEntitlementsRequest,
  ): Promise<ClientDto> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    const existing = await this.repository.findByIdOrThrow(db, id);
    this.policies.requireClientWrite(user, existing);
    const changes = ENTITLEMENT_FEATURES.filter(
      (feature) => input.entitlements[feature] !== undefined,
    ).map((feature) => ({ feature, enabled: input.entitlements[feature] === true }));
    if (changes.length === 0) return toClientDto(existing);
    const now = this.clock.now();
    const row = await db.$transaction(async (tx) => {
      for (const change of changes) {
        await tx.clientEntitlement.upsert({
          where: { clientId_feature: { clientId: id, feature: change.feature } },
          create: {
            clientId: id,
            tenantId,
            feature: change.feature,
            enabled: change.enabled,
            changedBy: user.userId,
            changedAt: now,
          },
          update: { enabled: change.enabled, changedBy: user.userId, changedAt: now },
        });
      }
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'client.entitlements.change',
          targetId: id,
          reason: changes.map((c) => `${c.feature}:${c.enabled}`).join(','),
        },
        tx,
      );
      return this.repository.findByIdOrThrow(tx, id);
    });
    return toClientDto(row);
  }

  // ---------------------------------------------------------------------------
  // LGPD (section 9)
  // ---------------------------------------------------------------------------

  /** Export of all data of one client. The other modules fill their sections through `ClientExportRegistry`. */
  async export(user: UserPrincipal, id: string): Promise<ClientExport> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    const existing = await this.repository.findByIdOrThrow(db, id);
    this.policies.requireClientRead(user, existing);
    const [history, consents] = await Promise.all([
      db.clientModalityChange.findMany({
        where: { clientId: id },
        orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
      }),
      db.consent.findMany({ where: { clientId: id }, orderBy: { acceptedAt: 'asc' } }),
    ]);
    const collected = await this.exports.collect({ tenantId, clientId: id, db });
    if (collected.failedSections.length > 0) {
      // Reduced function: the export goes out with the sections that worked; the problem is logged above.
      this.logger.warn(
        { tenantId, failedSections: collected.failedSections },
        'client export is incomplete',
      );
    }
    await this.audit.record({
      tenantId,
      actorType: 'USER',
      actorId: user.userId,
      action: 'client.export',
      targetId: id,
      reason:
        collected.failedSections.length > 0
          ? `incomplete:${collected.failedSections.join(',')}`
          : null,
    });
    return {
      exportedAt: this.clock.now().toISOString(),
      client: toClientDto(existing),
      modalityHistory: history.map(toModalityChangeDto),
      consents: consents.map(toConsentRecord),
      anamneses: collected.sections.anamneses,
      assessments: collected.sections.assessments,
      sheets: collected.sections.sheets,
      sessions: collected.sections.sessions,
      // The contributor of the service plans module maps its rows with the `ClientServicePlan` contract.
      servicePlans: collected.sections.servicePlans as ClientServicePlan[],
    };
  }

  /**
   * Soft delete: `deletedAt`, status INACTIVE, every link revoked (RN17). The data stays for the retention
   * window; `anonymizeClient` removes the personal data later. A deleted client is 404 everywhere.
   * AV-A1: the same transaction expires the PENDING anamneses of the client (no notice) and resolves all the
   * open notices of the client, because their target pages answer 404 from now on.
   */
  async softDelete(user: UserPrincipal, id: string): Promise<void> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    const existing = await this.repository.findByIdOrThrow(db, id);
    this.policies.requireClientWrite(user, existing);
    const now = this.clock.now();
    await db.$transaction(async (tx) => {
      await tx.client.update({
        where: { id },
        data: { deletedAt: now, status: 'INACTIVE', version: { increment: 1 } },
      });
      await this.links.revokeClientLinks(tx, {
        tenantId,
        clientId: id,
        actorId: user.userId,
        now,
      });
      await tx.anamnesis.updateMany({
        where: { clientId: id, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      });
      await this.notices.resolveForClient(tx, tenantId, id);
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'client.delete',
          targetId: id,
        },
        tx,
      );
    });
  }

  /**
   * LGPD anonymization of a soft-deleted client (section 9, A1/S1). In one transaction it replaces the
   * personal data of the client row with placeholders, runs the purger of each module (anamnesis answers,
   * assessment details and notes, sheet texts, session effort, the notices of the client), removes the IP hash and the link id of the
   * consents, and deletes the idempotency rows of the links of the client. The consent rows stay as the
   * proof of the legal basis (LGPD art. 16). After the commit, it deletes the posture photos.
   * Returns false when the client was anonymized before. Throws when the client is not deleted, and
   * `ClientPurgeIncompleteError` (no change) when a module has no purger.
   */
  async anonymizeClient(tenantId: string, clientId: string): Promise<boolean> {
    const missing = this.purgers.missingSections();
    if (missing.length > 0) {
      anonymizeFailureCounter.add(1, { reason: 'no-purger' });
      this.logger.error(
        { tenantId, clientId, missingSections: missing },
        'client anonymization refused: a module has no purger',
      );
      throw new ClientPurgeIncompleteError(missing);
    }
    const db = this.prisma.forTenant(tenantId);
    const now = this.clock.now();
    const outcome = await db.$transaction(async (tx) => {
      const client = await tx.client.findUnique({
        where: { id: clientId },
        select: { deletedAt: true, anonymizedAt: true },
      });
      if (!client) throw new NotFoundError('Client not found');
      if (!client.deletedAt) throw new ConflictError('Only a deleted client can be anonymized');
      if (client.anonymizedAt) return { anonymized: false, mediaKeys: [] as string[] };
      const mediaKeys: string[] = [];
      for (const purger of this.purgers.all()) {
        const result = await purger.purge(tx, tenantId, clientId);
        mediaKeys.push(...(result.mediaKeys ?? []));
      }
      await this.purgeOwnRows(tx, clientId);
      await tx.client.update({
        where: { id: clientId },
        data: {
          name: ANONYMIZED_NAME,
          phone: null,
          birthDate: null,
          sex: null,
          goal: null,
          pinHash: null,
          pinFailedAttempts: 0,
          pinLockedUntil: null,
          medicalClearanceAlert: false,
          anonymizedAt: now,
          version: { increment: 1 },
        },
      });
      await this.audit.record(
        {
          tenantId,
          actorType: 'SYSTEM',
          actorId: ANONYMIZE_ACTOR,
          action: 'client.anonymize',
          targetId: clientId,
        },
        tx,
      );
      return { anonymized: true, mediaKeys };
    });
    if (outcome.mediaKeys.length > 0) await this.deleteMedia(tenantId, clientId, outcome.mediaKeys);
    return outcome.anonymized;
  }

  /** Rows of the clients module: consents (keep the proof, drop the IP hash) and link idempotency rows. */
  private async purgeOwnRows(tx: TenantTx, clientId: string): Promise<void> {
    await tx.consent.updateMany({
      where: { clientId },
      data: { ipHash: null, linkId: null },
    });
    const links = await tx.magicLink.findMany({ where: { clientId }, select: { id: true } });
    if (links.length > 0) {
      await tx.idempotencyKey.deleteMany({
        where: { scope: { in: links.map((link) => `link:${link.id}`) } },
      });
    }
  }

  /**
   * Deletes the posture photos after the commit. The rows that held the keys are gone, so a failure is
   * logged with the keys (not personal data) and counted, so that an operator can delete them by hand.
   */
  private async deleteMedia(tenantId: string, clientId: string, keys: string[]): Promise<void> {
    const failedKeys: string[] = [];
    for (const key of keys) {
      try {
        await this.storage.deleteObject(key);
      } catch (error) {
        failedKeys.push(key);
        this.logger.error(
          { err: error, tenantId, clientId, key },
          'anonymization could not delete a media object',
        );
      }
    }
    if (failedKeys.length > 0) {
      mediaDeleteFailureCounter.add(failedKeys.length);
      this.logger.error(
        { tenantId, clientId, failedKeys, total: keys.length },
        'anonymization left media objects in the storage',
      );
    }
  }

  /** Batch of the retention script: every tenant, every client deleted more than `retentionDays` ago. */
  async anonymizeDeletedClients(
    retentionDays = DEFAULT_RETENTION_DAYS,
  ): Promise<{ tenants: number; candidates: number; anonymized: number; failed: number }> {
    const cutoff = new Date(this.clock.now().getTime() - retentionDays * 24 * 3600 * 1000);
    const tenants = await this.prisma.base.tenant.findMany({ select: { id: true } });
    const result = { tenants: tenants.length, candidates: 0, anonymized: 0, failed: 0 };
    for (const tenant of tenants) {
      const db = this.prisma.forTenant(tenant.id);
      const candidates = await db.client.findMany({
        where: { deletedAt: { lte: cutoff }, anonymizedAt: null },
        select: { id: true },
      });
      result.candidates += candidates.length;
      for (const candidate of candidates) {
        try {
          if (await this.anonymizeClient(tenant.id, candidate.id)) result.anonymized += 1;
        } catch (error) {
          // One failure must not stop the batch. The ids are not personal data.
          result.failed += 1;
          this.logger.error(
            { err: error, tenantId: tenant.id, clientId: candidate.id },
            'client anonymization failed',
          );
        }
      }
    }
    this.logger.info(result, 'anonymize-deleted-clients finished');
    return result;
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /** Only a user with tenant-wide read (TENANT_OWNER) assigns another trainer, and only a member of the tenant. */
  private async assertCanAssignTrainer(
    user: UserPrincipal,
    db: TenantPrisma,
    trainerId: string,
  ): Promise<void> {
    if (!this.policies.has(user, 'client:read:tenant')) {
      throw new ForbiddenError('Only the owner of the tenant can assign another trainer');
    }
    const membership = await db.membership.findFirst({
      where: { userId: trainerId, tenantId: db.tenantId },
      select: { id: true },
    });
    if (!membership) {
      throw new ValidationError('Validation failed', [
        { path: 'trainerId', message: 'The trainer is not a member of this tenant' },
      ]);
    }
  }

  /**
   * RN36 inside the transaction: locks the tenant row (`FOR UPDATE`) so two parallel activations cannot both
   * pass the count, reads the plan limit (RN37), and counts the ACTIVE clients that are not deleted.
   */
  private async assertCanActivate(tx: TenantTx, tenantId: string): Promise<void> {
    const rows = await tx.$queryRaw<
      { plan: Plan }[]
    >`SELECT "plan" FROM "tenants" WHERE "id" = ${tenantId}::uuid FOR UPDATE`;
    const plan = rows[0]?.plan;
    if (!plan) throw new NotFoundError('Tenant not found');
    const limit = await this.platformConfig.planLimitOf(plan);
    const activeCount = await this.repository.countActive(tx);
    if (!canActivateClient(activeCount, limit)) {
      this.logger.info({ tenantId, plan, limit, activeCount }, 'plan limit reached (RN36)');
      throw new DomainError(
        'PLAN_LIMIT_REACHED',
        409,
        'The plan limit of active clients was reached. Inactivate a client or change the plan.',
        { plan, limit, activeCount },
      );
    }
  }

  private updateData(input: UpdateClientRequest): Prisma.ClientUpdateManyMutationInput & {
    trainerId?: string;
  } {
    const data: Prisma.ClientUpdateManyMutationInput & { trainerId?: string } = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.birthDate !== undefined) data.birthDate = fromIsoDate(input.birthDate);
    if (input.sex !== undefined) data.sex = input.sex;
    if (input.goal !== undefined) data.goal = input.goal;
    if (input.status !== undefined) data.status = input.status;
    if (input.paymentStatus !== undefined) data.paymentStatus = input.paymentStatus;
    if (input.trainerId !== undefined) data.trainerId = input.trainerId;
    return data;
  }
}

export type { ClientRow };
