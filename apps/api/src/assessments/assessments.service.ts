import { Injectable } from '@nestjs/common';
import { ageAt, calculateSkinfold } from '@personallife/assessments';
import {
  POSTURE_CHECKLIST_VERSION,
  SkinfoldInput as SkinfoldInputSchema,
} from '@personallife/contracts';
import type {
  Assessment as AssessmentDto,
  AssessmentPage,
  AssessmentType,
  CreatePostureAssessmentRequest,
  CreateSkinfoldAssessmentRequest,
  LinkAssessmentsResponse,
  ListAssessmentsQuery,
  SkinfoldEvolution,
  SkinfoldInput,
  SkinfoldResult,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import { PolicyService } from '../authz/policies';
import type { LinkPrincipal, UserPrincipal } from '../authz/principal';
import { ForbiddenError, NotFoundError, ValidationError } from '../common/errors/domain-error';
import { EntitlementsService } from '../entitlements/entitlements.service';
import type { Prisma } from '../generated/prisma/client';
import { keyBelongsTo } from '../media/media-keys';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { toAssessmentDto, toEvolutionPoint } from './assessment.mapper';
import type { AssessmentRow } from './assessment.mapper';
import { decodeCursor, encodeCursor } from './cursor';
import { assertPostureFindings } from './posture-validation';

const DETAIL = { skinfold: true, posture: true } as const;

/** Skinfold (RN31, RN32, RN34), posture (RN33), history (RN30), and the client view (RN35). */
@Injectable()
export class AssessmentsService {
  private readonly logger = getLogger('assessments');

  constructor(
    private readonly prisma: PrismaService,
    private readonly policies: PolicyService,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
    private readonly media: MediaService,
  ) {}

  /** Calculates without a write. The DTO pipe validated the input. */
  preview(input: SkinfoldInput): SkinfoldResult {
    return calculateSkinfold(input);
  }

  async createSkinfold(
    user: UserPrincipal,
    clientId: string,
    input: CreateSkinfoldAssessmentRequest,
  ): Promise<AssessmentDto> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const client = await this.requireClient(db, clientId);
    this.policies.requireClientWrite(user, client);
    if (!client.sex) {
      throw new ValidationError(
        'The client has no sex in the record. Set the sex of the client before a skinfold assessment (RN32).',
        [{ path: 'sex', message: 'The client record has no sex' }],
      );
    }
    const performedAt = new Date(input.performedAt);
    let ageYears = input.ageYears;
    if (ageYears === undefined) {
      if (!client.birthDate) {
        throw new ValidationError(
          'The client has no birth date. Send ageYears or set the birth date of the client.',
          [{ path: 'ageYears', message: 'Required when the client has no birth date' }],
        );
      }
      ageYears = ageAt(client.birthDate, performedAt);
    }
    const parsed = SkinfoldInputSchema.safeParse({
      sex: client.sex,
      ageYears,
      heightCm: input.heightCm,
      weightKg: input.weightKg,
      targetFatPct: input.targetFatPct,
      folds: input.folds,
    });
    if (!parsed.success) {
      throw new ValidationError(
        'Skinfold input is invalid',
        parsed.error.issues.map((issue) => ({
          path: issue.path.map(String).join('.'),
          message: issue.message,
        })),
      );
    }
    const result = calculateSkinfold(parsed.data);
    const row = await db.$transaction(async (tx) => {
      const created = await tx.assessment.create({
        data: {
          tenantId,
          clientId,
          trainerId: user.userId,
          type: 'SKINFOLD',
          performedAt,
          notes: input.notes ?? null,
          skinfold: {
            create: {
              tenantId,
              protocol: result.protocol,
              formulaVersion: result.formulaVersion,
              sex: parsed.data.sex,
              ageYears: parsed.data.ageYears,
              heightCm: input.heightCm,
              weightKg: input.weightKg,
              targetFatPct: result.targetFatPct,
              folds: input.folds as Prisma.InputJsonObject,
              girths: input.girths as Prisma.InputJsonObject,
              sumFoldsMm: result.sumFoldsMm,
              bodyDensity: result.bodyDensity,
              fatPct: result.fatPct,
              fatMassKg: result.fatMassKg,
              leanMassKg: result.leanMassKg,
              idealWeightKg: result.idealWeightKg,
            },
          },
        },
        include: DETAIL,
      });
      await this.recordAudit(tx, tenantId, user, 'assessment.create', created.id, 'SKINFOLD');
      return created;
    });
    this.logger.info({ tenantId, type: 'SKINFOLD' }, 'assessment recorded');
    return toAssessmentDto(row);
  }

  async createPosture(
    user: UserPrincipal,
    clientId: string,
    input: CreatePostureAssessmentRequest,
  ): Promise<AssessmentDto> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const client = await this.requireClient(db, clientId);
    this.policies.requireClientWrite(user, client);
    assertPostureFindings(input.findings);
    const badKeys = input.photoKeys
      .map((key, index) => ({ key, index }))
      .filter(({ key }) => !keyBelongsTo(key, tenantId, 'POSTURE_PHOTO'));
    if (badKeys.length > 0) {
      throw new ValidationError(
        'A photo key does not belong to this tenant or to the purpose POSTURE_PHOTO',
        badKeys.map(({ index }) => ({
          path: `photoKeys.${index}`,
          message: 'Key is not a POSTURE_PHOTO upload of this tenant',
        })),
      );
    }
    const row = await db.$transaction(async (tx) => {
      const created = await tx.assessment.create({
        data: {
          tenantId,
          clientId,
          trainerId: user.userId,
          type: 'POSTURE',
          performedAt: new Date(input.performedAt),
          notes: input.notes ?? null,
          posture: {
            create: {
              tenantId,
              checklistVersion: POSTURE_CHECKLIST_VERSION,
              findings: input.findings as unknown as Prisma.InputJsonArray,
              photoKeys: input.photoKeys,
            },
          },
        },
        include: DETAIL,
      });
      await this.recordAudit(tx, tenantId, user, 'assessment.create', created.id, 'POSTURE');
      return created;
    });
    this.logger.info(
      { tenantId, type: 'POSTURE', photos: input.photoKeys.length },
      'assessment recorded',
    );
    return this.withPhotos(row);
  }

  /** History of the trainer (RN30): the flags do not filter this list. */
  async list(
    user: UserPrincipal,
    clientId: string,
    query: ListAssessmentsQuery,
  ): Promise<AssessmentPage> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const client = await this.requireClient(db, clientId);
    this.policies.requireClientRead(user, client);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    const rows = await db.assessment.findMany({
      where: {
        clientId,
        ...(query.type ? { type: query.type } : {}),
        ...(cursor
          ? {
              OR: [
                { performedAt: { lt: cursor.performedAt } },
                { performedAt: cursor.performedAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ performedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      include: DETAIL,
    });
    const pageRows = rows.slice(0, query.limit);
    const last = rows.length > query.limit ? pageRows[pageRows.length - 1] : undefined;
    const items = await Promise.all(pageRows.map((row) => this.withPhotos(row)));
    return {
      items,
      nextCursor: last ? encodeCursor({ performedAt: last.performedAt, id: last.id }) : null,
    };
  }

  async get(user: UserPrincipal, assessmentId: string): Promise<AssessmentDto> {
    const { row, client } = await this.requireAssessment(user, assessmentId);
    this.policies.requireClientRead(user, client);
    return this.withPhotos(row);
  }

  /** Hard delete with the audit row `assessment.delete`. The stored photos are removed best-effort after the commit. */
  async remove(user: UserPrincipal, assessmentId: string): Promise<void> {
    const tenantId = this.requireTenant(user);
    const { row, client } = await this.requireAssessment(user, assessmentId);
    this.policies.requireClientWrite(user, client);
    const db = this.prisma.forTenant(tenantId);
    await db.$transaction(async (tx) => {
      await tx.assessment.delete({ where: { id: assessmentId } });
      await this.recordAudit(tx, tenantId, user, 'assessment.delete', assessmentId, row.type);
    });
    if (row.posture && row.posture.photoKeys.length > 0)
      await this.media.deleteObjects(row.posture.photoKeys);
    this.logger.info({ tenantId, type: row.type }, 'assessment deleted');
  }

  async evolution(user: UserPrincipal, clientId: string): Promise<SkinfoldEvolution> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const client = await this.requireClient(db, clientId);
    this.policies.requireClientRead(user, client);
    return { points: await this.evolutionPoints(db, clientId) };
  }

  /** Client view (RN35): only the types whose flag is on; photos as signed URLs. */
  async listForLink(principal: LinkPrincipal): Promise<LinkAssessmentsResponse> {
    const db = this.prisma.forTenant(principal.tenantId);
    const types = await this.entitlements.enabledAssessmentTypes(principal.clientId, db);
    if (types.length === 0) return { assessments: [] };
    const rows = await db.assessment.findMany({
      where: { clientId: principal.clientId, type: { in: types } },
      orderBy: [{ performedAt: 'desc' }, { id: 'desc' }],
      include: DETAIL,
    });
    return { assessments: await Promise.all(rows.map((row) => this.withPhotos(row))) };
  }

  /** Evolution for the client view (RN35). Empty when the skinfold flag is off. */
  async evolutionForLink(principal: LinkPrincipal): Promise<SkinfoldEvolution> {
    const db = this.prisma.forTenant(principal.tenantId);
    const types = await this.entitlements.enabledAssessmentTypes(principal.clientId, db);
    if (!types.includes('SKINFOLD')) return { points: [] };
    return { points: await this.evolutionPoints(db, principal.clientId) };
  }

  // ---------------------------------------------------------------------------

  private async evolutionPoints(db: TenantTx, clientId: string) {
    const rows = await db.assessment.findMany({
      where: { clientId, type: 'SKINFOLD' },
      orderBy: [{ performedAt: 'asc' }, { id: 'asc' }],
      include: DETAIL,
    });
    return rows.map(toEvolutionPoint);
  }

  private async withPhotos(row: AssessmentRow): Promise<AssessmentDto> {
    if (row.type !== 'POSTURE' || !row.posture) return toAssessmentDto(row);
    return toAssessmentDto(row, await this.media.signedReadUrls(row.posture.photoKeys));
  }

  private recordAudit(
    tx: TenantTx,
    tenantId: string,
    user: UserPrincipal,
    action: string,
    targetId: string,
    type: AssessmentType,
  ) {
    return this.audit.record(
      { tenantId, actorType: 'USER', actorId: user.userId, action, targetId, reason: type },
      tx,
    );
  }

  private requireTenant(user: UserPrincipal): string {
    if (!user.tenantId) throw new ForbiddenError('No active tenant');
    return user.tenantId;
  }

  private async requireClient(db: TenantTx, clientId: string) {
    const client = await db.client.findUnique({ where: { id: clientId } });
    if (!client || client.deletedAt) throw new NotFoundError('Client not found');
    return client;
  }

  private async requireAssessment(user: UserPrincipal, assessmentId: string) {
    const db = this.prisma.forTenant(this.requireTenant(user));
    const row = await db.assessment.findUnique({
      where: { id: assessmentId },
      include: { ...DETAIL, client: { select: { trainerId: true, deletedAt: true } } },
    });
    if (!row || row.client.deletedAt) throw new NotFoundError('Assessment not found');
    const { client, ...assessment } = row;
    return { row: assessment as AssessmentRow, client };
  }
}
