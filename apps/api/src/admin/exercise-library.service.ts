import { Inject, Injectable } from '@nestjs/common';
import type {
  Exercise,
  ExerciseImportResult,
  ExercisePage,
  ListExerciseLibraryQuery,
  SaveExerciseRequest,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import { NotFoundError } from '../common/errors/domain-error';
import { optionalExerciseFields } from '../exercises/exercise.mapper';
import { exerciseSearchWhere } from '../exercises/exercise-search';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import type { Prisma } from '../generated/prisma/client';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { decodeCursor, toPage } from './cursor';
import { importExerciseRows, loadExerciseRows, loadExerciseTranslations } from './exercise-import';
import { toExercise } from './mappers';
import { PlatformPrisma } from './platform-prisma';

/** The full RepDB file is 643 upserts in one transaction. */
const IMPORT_TX_TIMEOUT_MS = 120_000;
const IMPORT_TX_MAX_WAIT_MS = 10_000;

/** The platform exercise library (`tenantId = null`, section 8.3). Tenant rows are never touched here. */
@Injectable()
export class ExerciseLibraryService {
  private readonly logger = getLogger('admin');

  constructor(
    private readonly platform: PlatformPrisma,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListExerciseLibraryQuery): Promise<ExercisePage> {
    const cursorId = decodeCursor(query.cursor);
    const db = this.platform.db;
    const search = query.q ? await exerciseSearchWhere(db, query.q, { tenantId: null }) : {};
    const rows = await db.exercise.findMany({
      where: {
        tenantId: null,
        ...(query.includeInactive ? {} : { active: true }),
        ...(query.bodyPart ? { bodyPart: query.bodyPart } : {}),
        ...search,
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: query.limit + 1,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toExercise), nextCursor: page.nextCursor };
  }

  private toData(input: SaveExerciseRequest): Prisma.ExerciseUncheckedUpdateInput {
    return {
      name: input.name,
      category: input.category ?? null,
      level: input.level ?? null,
      force: input.force ?? null,
      mechanic: input.mechanic ?? null,
      equipment: input.equipment ?? null,
      primaryMuscles: input.primaryMuscles,
      secondaryMuscles: input.secondaryMuscles,
      instructions: input.instructions,
      mediaUrl: input.mediaUrl ?? null,
      ...optionalExerciseFields(input),
      ...(input.active === undefined ? {} : { active: input.active }),
    };
  }

  /** Creates a platform row. The audit row is in the same transaction (review finding A12). */
  async create(admin: UserPrincipal, input: SaveExerciseRequest): Promise<Exercise> {
    const row = await this.platform.db.$transaction(async (tx) => {
      const created = await tx.exercise.create({
        data: {
          ...this.toData(input),
          name: input.name,
          tenantId: null,
        } as Prisma.ExerciseUncheckedCreateInput,
      });
      await this.recordAudit(tx, admin, 'admin.exercise.create', created.id);
      return created;
    });
    return toExercise(row);
  }

  /** Updates a platform row only. A tenant exercise with this id answers 404. The audit row is in the transaction. */
  async update(
    admin: UserPrincipal,
    exerciseId: string,
    input: SaveExerciseRequest,
  ): Promise<Exercise> {
    const row = await this.platform.db.$transaction(async (tx) => {
      const existing = await tx.exercise.findFirst({
        where: { id: exerciseId, tenantId: null },
        select: { id: true },
      });
      if (!existing) throw new NotFoundError('Platform exercise not found');
      const updated = await tx.exercise.update({
        where: { id: exerciseId },
        data: this.toData(input),
      });
      await this.recordAudit(tx, admin, 'admin.exercise.save', exerciseId);
      return updated;
    });
    return toExercise(row);
  }

  /**
   * Runs the same RepDB import as the seed (`SEED_EXERCISES_FILE` or the download of the pinned commit,
   * plus the pt-BR overlay) and returns the counts. The images are not part of it (section 15.2.1:
   * `media:import-repdb`). All the upserts and the audit row are in one transaction: a database error or a
   * failed audit row rolls back the full import. A row that the mapping refuses is only counted.
   */
  async import(admin: UserPrincipal): Promise<ExerciseImportResult> {
    const rows = await loadExerciseRows({
      file: this.config.SEED_EXERCISES_FILE,
      url: this.config.EXERCISES_IMPORT_URL,
    });
    const translations = await loadExerciseTranslations(this.config.EXERCISES_PTBR_FILE);
    const report = await this.platform.db.$transaction(
      async (tx) => {
        const result = await importExerciseRows(tx, rows, translations, this.logger, {
          stopOnDatabaseError: true,
        });
        await this.recordAudit(
          tx,
          admin,
          'admin.exercise.import',
          null,
          `imported:${result.imported} rejected:${result.rejected}`,
        );
        return result;
      },
      { maxWait: IMPORT_TX_MAX_WAIT_MS, timeout: IMPORT_TX_TIMEOUT_MS },
    );
    this.logger.info({ ...report, unmappedValues: undefined }, 'exercise library imported');
    return report;
  }

  private async recordAudit(
    tx: Prisma.TransactionClient,
    admin: UserPrincipal,
    action: string,
    targetId: string | null,
    reason: string | null = null,
  ): Promise<void> {
    await this.audit.record(
      { tenantId: null, actorType: 'USER', actorId: admin.userId, action, targetId, reason },
      tx as unknown as TenantTx,
    );
  }
}
