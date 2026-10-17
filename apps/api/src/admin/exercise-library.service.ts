import { Inject, Injectable } from '@nestjs/common';
import type {
  Exercise,
  ExerciseImportResult,
  ExercisePage,
  ListExerciseLibraryQuery,
  SaveExerciseRequest,
} from '@personallife/contracts';
import { NotFoundError } from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import type { Prisma } from '../generated/prisma/client';
import { getLogger } from '../telemetry/logger';
import { decodeCursor, toPage } from './cursor';
import { importExerciseRows, loadExerciseRows } from './exercise-import';
import { toExercise } from './mappers';
import { PlatformPrisma } from './platform-prisma';

/** The platform exercise library (`tenantId = null`, section 8.3). Tenant rows are never touched here. */
@Injectable()
export class ExerciseLibraryService {
  private readonly logger = getLogger('admin');

  constructor(
    private readonly platform: PlatformPrisma,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async list(query: ListExerciseLibraryQuery): Promise<ExercisePage> {
    const cursorId = decodeCursor(query.cursor);
    const rows = await this.platform.db.exercise.findMany({
      where: {
        tenantId: null,
        ...(query.includeInactive ? {} : { active: true }),
        ...(query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {}),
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
      ...(input.active === undefined ? {} : { active: input.active }),
    };
  }

  async create(input: SaveExerciseRequest): Promise<Exercise> {
    const row = await this.platform.db.exercise.create({
      data: {
        ...this.toData(input),
        name: input.name,
        tenantId: null,
      } as Prisma.ExerciseUncheckedCreateInput,
    });
    return toExercise(row);
  }

  /** Updates a platform row only. A tenant exercise with this id answers 404. */
  async update(exerciseId: string, input: SaveExerciseRequest): Promise<Exercise> {
    const existing = await this.platform.db.exercise.findFirst({
      where: { id: exerciseId, tenantId: null },
      select: { id: true },
    });
    if (!existing) throw new NotFoundError('Platform exercise not found');
    const row = await this.platform.db.exercise.update({
      where: { id: exerciseId },
      data: this.toData(input),
    });
    return toExercise(row);
  }

  /** Runs the same import as the seed (`SEED_EXERCISES_FILE` or the download) and returns the counts. */
  async import(): Promise<ExerciseImportResult> {
    const rows = await loadExerciseRows({
      file: this.config.SEED_EXERCISES_FILE,
      url: this.config.EXERCISES_IMPORT_URL,
    });
    const report = await importExerciseRows(this.platform.db, rows, this.logger);
    this.logger.info({ ...report, unmappedValues: undefined }, 'exercise library imported');
    return report;
  }
}
