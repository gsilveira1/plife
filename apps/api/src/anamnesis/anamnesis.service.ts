import { Injectable } from '@nestjs/common';
import { AnamnesisAnswers } from '@personallife/contracts';
import type {
  AnamnesisDetail,
  AnamnesisPage,
  AnamnesisRequestCreated,
  LinkAnamnesisView,
  ListAnamnesesQuery,
  RequestAnamnesisRequest,
  SubmitAnamnesisRequest,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import { PolicyService } from '../authz/policies';
import { tenantOf } from '../authz/principal';
import type { LinkPrincipal, UserPrincipal } from '../authz/principal';
import { findClientOrThrow } from '../clients/client-lookup';
import { Clock } from '../common/clock';
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../common/errors/domain-error';
import { keysetPage } from '../common/pagination/keyset-cursor';
import { TenantKeyService } from '../crypto/tenant-key.service';
import type { Anamnesis } from '../generated/prisma/client';
import { MagicLinksService } from '../magic-links/magic-links.service';
import { NoticesService } from '../notices/notices.service';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { AnamnesisExpiryService } from './anamnesis-expiry.service';
import {
  ANAMNESIS_READ_NOTICE_TYPES,
  anamnesisNoticeKey,
  anamnesisNoticeSubject,
  submittedNoticeType,
} from './anamnesis-notices';
import { AnamnesisTemplatesService } from './anamnesis-templates.service';
import { ANAMNESIS_CURSOR, parseTemplateSchema, toAnamnesisDto } from './mapper';
import {
  ANAMNESIS_TTL_MS,
  isPastExpiry,
  medicalClearanceAlert,
  pruneHiddenAnswers,
  schemaForModality,
  validateAnswers,
} from './rules';

type AnamnesisWithTemplate = Anamnesis & { template: { id: string; schema: unknown } };

/**
 * Anamnesis requests and answers (RN19, RN38, section 9). The answers are stored only as AES-256-GCM
 * ciphertext under the tenant data key, with the anamnesis id as AAD. Answers never reach the logs.
 */
@Injectable()
export class AnamnesisService {
  private readonly logger = getLogger('anamnesis');

  constructor(
    private readonly prisma: PrismaService,
    private readonly templates: AnamnesisTemplatesService,
    private readonly expiry: AnamnesisExpiryService,
    private readonly links: MagicLinksService,
    private readonly keys: TenantKeyService,
    private readonly audit: AuditService,
    private readonly policies: PolicyService,
    private readonly clock: Clock,
    private readonly notices: NoticesService,
  ) {}

  // ---------------------------------------------------------------------------
  // Trainer routes
  // ---------------------------------------------------------------------------

  /**
   * Creates the request and its link. A client has at most one PENDING anamnesis: the previous one is
   * expired and its link revoked in the same transaction ("reabrir para correção", RN19). The
   * `ANAMNESIS_EXPIRED` notices of the earlier anamneses of the client become resolved (notices plan, step 4).
   */
  async request(
    user: UserPrincipal,
    clientId: string,
    input: RequestAnamnesisRequest,
  ): Promise<AnamnesisRequestCreated> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    const client = await findClientOrThrow(db, clientId);
    this.policies.requireClientWrite(user, client);
    const now = this.clock.now();
    const expiresAt = new Date(now.getTime() + ANAMNESIS_TTL_MS);
    const template = await this.templates.resolveForRequest(db, tenantId, input.templateId);
    parseTemplateSchema(template);

    const result = await db.$transaction(async (tx) => {
      await this.resolveExpiredNotices(tx, tenantId, clientId);
      await this.closePending(tx, clientId, now);
      const created = await tx.anamnesis.create({
        data: {
          tenantId,
          clientId,
          templateId: template.id,
          templateVersion: template.version,
          status: 'PENDING',
          modalityAtRequest: client.modality,
          requestedById: user.userId,
          requestedAt: now,
          expiresAt,
        },
      });
      const link = await this.links.createAnamnesisLink(tx, {
        tenantId,
        clientId,
        anamnesisId: created.id,
        expiresAt,
        createdById: user.userId,
      });
      const row = await tx.anamnesis.update({
        where: { id: created.id },
        data: { linkId: link.link.id },
      });
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'anamnesis.request',
          targetId: created.id,
        },
        tx,
      );
      return { row, link };
    });
    return {
      anamnesis: toAnamnesisDto(result.row),
      link: {
        id: result.link.link.id,
        url: result.link.url,
        expiresAt: expiresAt.toISOString(),
      },
    };
  }

  /** Cursor list of the anamneses of a client, newest first. Expires the due rows first (lazy expiry). */
  async list(
    user: UserPrincipal,
    clientId: string,
    query: ListAnamnesesQuery,
  ): Promise<AnamnesisPage> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    const client = await findClientOrThrow(db, clientId);
    this.policies.requireClientRead(user, client);
    await this.expiry.expirePending(tenantId, this.clock.now());
    const rows = await db.anamnesis.findMany({
      where: { clientId, ...(query.status ? { status: query.status } : {}) },
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: ANAMNESIS_CURSOR.decode(query.cursor), skip: 1 } : {}),
    });
    const page = keysetPage(rows, query.limit, (last) => ANAMNESIS_CURSOR.encode({ id: last.id }));
    return { items: page.items.map(toAnamnesisDto), nextCursor: page.nextCursor };
  }

  /**
   * Trainer read with the decrypted answers. Writes the `anamnesis.read` audit row in the same request
   * (section 9) and resolves the submit notices of the anamnesis with one UPDATE (notices plan, step 4).
   */
  async detail(user: UserPrincipal, anamnesisId: string): Promise<AnamnesisDetail> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    const row = await db.anamnesis.findUnique({
      where: { id: anamnesisId },
      include: {
        template: { select: { id: true, schema: true } },
        client: { select: { trainerId: true, deletedAt: true } },
      },
    });
    // S2: a deleted client is 404 everywhere, also for the anamneses that it submitted.
    if (!row || row.client.deletedAt) throw new NotFoundError('Anamnesis not found');
    this.policies.requireClientRead(user, row.client);
    return db.$transaction(async (tx) => {
      const answers = await this.decryptAnswers(tx, tenantId, row);
      await this.notices.resolveMany(tx, tenantId, ANAMNESIS_READ_NOTICE_TYPES, [
        anamnesisNoticeKey(row.id),
      ]);
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'anamnesis.read',
          targetId: row.id,
        },
        tx,
      );
      return this.toDetail(row, answers);
    });
  }

  // ---------------------------------------------------------------------------
  // Client routes (magic link)
  // ---------------------------------------------------------------------------

  /** The questions of the request, filtered by the modality at request time; the answers after the submission. */
  async linkView(principal: LinkPrincipal): Promise<LinkAnamnesisView> {
    const db = this.prisma.forTenant(principal.tenantId);
    const row = await this.requireLinkAnamnesis(db, principal);
    const answers =
      row.status === 'SUBMITTED' ? await this.decryptAnswers(db, principal.tenantId, row) : null;
    return this.toLinkView(row, answers);
  }

  /**
   * Single submission (RN19): validates, encrypts, marks SUBMITTED, and updates the RN38 alert of the client.
   * In the same transaction, it raises one notice: `MEDICAL_CLEARANCE` with the alert, else `ANAMNESIS_SUBMITTED`.
   */
  async submit(
    principal: LinkPrincipal,
    input: SubmitAnamnesisRequest,
  ): Promise<LinkAnamnesisView> {
    const tenantId = principal.tenantId;
    const db = this.prisma.forTenant(tenantId);
    const row = await this.requireLinkAnamnesis(db, principal);
    const now = this.clock.now();
    this.assertPending(row, now);
    // The full schema: the rules hide the sections of other modalities, and their answers are pruned.
    const schema = parseTemplateSchema(row.template);
    const issues = validateAnswers(schema, row.modalityAtRequest, input.answers);
    if (issues.length > 0) throw new ValidationError('Answers are invalid', issues);
    const answers = pruneHiddenAnswers(schema, row.modalityAtRequest, input.answers);
    const alert = medicalClearanceAlert(schema, row.modalityAtRequest, answers);

    const { updated, raised } = await db.$transaction(async (tx) => {
      const encrypted = await this.keys.encrypt(
        tx,
        tenantId,
        Buffer.from(JSON.stringify(answers), 'utf8'),
        row.id,
      );
      const result = await tx.anamnesis.updateMany({
        where: { id: row.id, status: 'PENDING' },
        data: {
          status: 'SUBMITTED',
          submittedAt: now,
          answersCiphertext: new Uint8Array(encrypted.ciphertext),
          keyVersion: encrypted.keyVersion,
          medicalClearanceAlert: alert,
        },
      });
      if (result.count === 0)
        throw new ConflictError('Anamnesis was already submitted', 'ANAMNESIS_ALREADY_SUBMITTED');
      await tx.client.update({
        where: { id: row.clientId },
        data: { medicalClearanceAlert: alert },
      });
      const raised = await this.notices.raise(
        tx,
        tenantId,
        submittedNoticeType(alert),
        anamnesisNoticeSubject(row),
      );
      await this.audit.record(
        {
          tenantId,
          actorType: 'MAGIC_LINK',
          actorId: principal.linkId,
          action: 'anamnesis.submit',
          targetId: row.id,
          reason: alert ? 'medical-clearance-alert' : null,
        },
        tx,
      );
      const updated = await tx.anamnesis.findUniqueOrThrow({
        where: { id: row.id },
        include: { template: { select: { id: true, schema: true } } },
      });
      return { updated, raised };
    });
    await this.notices.afterCommit(raised);
    this.logger.info(
      { tenantId, anamnesisId: row.id, medicalClearanceAlert: alert },
      'anamnesis submitted',
    );
    return this.toLinkView(updated, answers);
  }

  // ---------------------------------------------------------------------------
  // Shared helpers (the export service uses `decryptAnswers` and `toDetail`)
  // ---------------------------------------------------------------------------

  async decryptAnswers(
    tx: TenantTx,
    tenantId: string,
    row: Pick<Anamnesis, 'id' | 'answersCiphertext' | 'status'>,
  ): Promise<AnamnesisAnswers | null> {
    if (row.status !== 'SUBMITTED' || !row.answersCiphertext) return null;
    const plaintext = await this.keys.decrypt(
      tx,
      tenantId,
      Buffer.from(row.answersCiphertext),
      row.id,
    );
    return AnamnesisAnswers.parse(JSON.parse(plaintext.toString('utf8')));
  }

  toDetail(row: AnamnesisWithTemplate, answers: AnamnesisAnswers | null): AnamnesisDetail {
    return {
      ...toAnamnesisDto(row),
      schema: schemaForModality(parseTemplateSchema(row.template), row.modalityAtRequest),
      answers,
    };
  }

  private toLinkView(
    row: AnamnesisWithTemplate,
    answers: AnamnesisAnswers | null,
  ): LinkAnamnesisView {
    return {
      id: row.id,
      status: row.status,
      templateVersion: row.templateVersion,
      modality: row.modalityAtRequest,
      expiresAt: row.expiresAt.toISOString(),
      submittedAt: row.submittedAt?.toISOString() ?? null,
      schema: schemaForModality(parseTemplateSchema(row.template), row.modalityAtRequest),
      answers,
    };
  }

  /** Resolves the `ANAMNESIS_EXPIRED` notices of the expired anamneses of the client, with one UPDATE. */
  private async resolveExpiredNotices(
    tx: TenantTx,
    tenantId: string,
    clientId: string,
  ): Promise<void> {
    const expired = await tx.anamnesis.findMany({
      where: { clientId, status: 'EXPIRED' },
      select: { id: true },
    });
    await this.notices.resolveMany(
      tx,
      tenantId,
      ['ANAMNESIS_EXPIRED'],
      expired.map((row) => anamnesisNoticeKey(row.id)),
    );
  }

  /** Expires the open request of the client and revokes its link (RN19 "reabrir"). */
  private async closePending(tx: TenantTx, clientId: string, now: Date): Promise<void> {
    const pending = await tx.anamnesis.findMany({
      where: { clientId, status: 'PENDING' },
      select: { id: true },
    });
    if (pending.length === 0) return;
    const ids = pending.map((row) => row.id);
    await tx.anamnesis.updateMany({
      where: { id: { in: ids } },
      data: { status: 'EXPIRED' },
    });
    await tx.magicLink.updateMany({
      where: { type: 'ANAMNESIS', anamnesisId: { in: ids }, revokedAt: null },
      data: { revokedAt: now, version: { increment: 1 } },
    });
  }

  private assertPending(row: Anamnesis, now: Date): void {
    if (row.status === 'SUBMITTED')
      throw new ConflictError('Anamnesis was already submitted', 'ANAMNESIS_ALREADY_SUBMITTED');
    if (row.status === 'EXPIRED' || isPastExpiry(row.expiresAt, now))
      throw new DomainError('ANAMNESIS_EXPIRED', 410, 'Anamnesis expired');
  }

  private async requireLinkAnamnesis(
    db: TenantTx,
    principal: LinkPrincipal,
  ): Promise<AnamnesisWithTemplate> {
    if (principal.linkType !== 'ANAMNESIS' || !principal.anamnesisId)
      throw new ForbiddenError('Link is not an anamnesis link');
    const row = await db.anamnesis.findUnique({
      where: { id: principal.anamnesisId },
      include: { template: { select: { id: true, schema: true } } },
    });
    // RN16: the link reaches only its own object.
    if (!row || row.clientId !== principal.clientId) throw new NotFoundError('Anamnesis not found');
    return row;
  }
}
