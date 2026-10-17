import { Injectable } from '@nestjs/common';
import type {
  Exercise as ExerciseDto,
  ExercisePage,
  ListExercisesQuery,
  SaveExerciseRequest,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../common/errors/domain-error';
import type { Exercise } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { toExerciseDto } from './exercise.mapper';
import { ExercisesRepository } from './exercises.repository';

const PLATFORM_ROW_MESSAGE = 'Platform exercises are managed in the admin console';

/** Exercise library (section 8.3): the platform rows are read only here; the tenant rows have a CRUD. */
@Injectable()
export class ExercisesService {
  private readonly logger = getLogger('exercises');

  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: ExercisesRepository,
    private readonly audit: AuditService,
  ) {}

  async list(user: UserPrincipal, query: ListExercisesQuery): Promise<ExercisePage> {
    const tenantId = this.requireTenant(user);
    const page = await this.repository.list(this.prisma.forTenant(tenantId), tenantId, query);
    return { items: page.rows.map(toExerciseDto), nextCursor: page.nextCursor };
  }

  async get(user: UserPrincipal, id: string): Promise<ExerciseDto> {
    const db = this.prisma.forTenant(this.requireTenant(user));
    return toExerciseDto(await this.requireRow(db, id));
  }

  async create(user: UserPrincipal, input: SaveExerciseRequest): Promise<ExerciseDto> {
    const tenantId = this.requireTenant(user);
    const row = await this.repository.create(this.prisma.forTenant(tenantId), input);
    this.logger.info({ tenantId, exerciseId: row.id }, 'tenant exercise created');
    return toExerciseDto(row);
  }

  async update(user: UserPrincipal, id: string, input: SaveExerciseRequest): Promise<ExerciseDto> {
    const db = this.prisma.forTenant(this.requireTenant(user));
    const row = await this.requireRow(db, id);
    this.requireTenantRow(row);
    return toExerciseDto(await this.repository.update(db, id, input));
  }

  /**
   * Deactivates a tenant exercise (never a hard delete: old sheets keep their history).
   * A sheet item that references the exercise blocks the action (409).
   */
  async remove(user: UserPrincipal, id: string): Promise<void> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const row = await this.requireRow(db, id);
    this.requireTenantRow(row);
    const references = await this.repository.countReferences(db, id);
    if (references > 0)
      throw new ConflictError(`Exercise is referenced by ${references} sheet item(s)`);
    if (!row.active) return;
    await this.repository.deactivate(db, id);
    await this.audit.record({
      tenantId,
      actorType: 'USER',
      actorId: user.userId,
      action: 'exercise.deactivate',
      targetId: id,
    });
  }

  /**
   * Wave 2 entry point of the sheets module: makes sure that every id is visible to the tenant.
   * `allowInactive` lists ids that a sheet already references, so an old item survives a deactivation.
   */
  async assertVisible(
    db: TenantTx,
    exerciseIds: string[],
    allowInactive: ReadonlySet<string> = new Set(),
  ): Promise<Map<string, Exercise>> {
    const unique = [...new Set(exerciseIds)];
    const rows = await this.repository.findByIds(db, unique);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const errors: { path: string; message: string }[] = [];
    for (const id of unique) {
      const row = byId.get(id);
      if (!row) errors.push({ path: `exerciseId:${id}`, message: 'Exercise not found' });
      else if (!row.active && !allowInactive.has(id))
        errors.push({ path: `exerciseId:${id}`, message: 'Exercise is inactive' });
    }
    if (errors.length > 0) throw new ValidationError('Unknown or inactive exercise', errors);
    return byId;
  }

  private requireTenant(user: UserPrincipal): string {
    if (!user.tenantId) throw new ForbiddenError('No active tenant');
    return user.tenantId;
  }

  private async requireRow(db: TenantTx, id: string): Promise<Exercise> {
    const row = await this.repository.findById(db, id);
    if (!row) throw new NotFoundError('Exercise not found');
    return row;
  }

  private requireTenantRow(row: Exercise): void {
    if (row.tenantId === null) throw new ForbiddenError(PLATFORM_ROW_MESSAGE);
  }
}
