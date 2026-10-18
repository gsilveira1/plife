import { Injectable } from '@nestjs/common';
import type {
  CreateSheetRequest,
  Sheet as SheetDto,
  SheetPage,
  SheetWithExercises,
  UpdateSheetRequest,
  WorkoutInput,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import { PolicyService } from '../authz/policies';
import type { UserPrincipal } from '../authz/principal';
import { Clock } from '../common/clock';
import { ConflictError, ForbiddenError, NotFoundError } from '../common/errors/domain-error';
import { ExerciseMediaReader } from '../exercise-media/exercise-media.reader';
import { ExercisesService } from '../exercises/exercises.service';
import { Prisma } from '../generated/prisma/client';
import type { Client } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { planActivation } from './activation';
import type { ListAllSheetsQuery } from './dto';
import { normalizeWorkoutOrders } from './sheet-orders';
import {
  exerciseIdsOf,
  toSheetDto,
  toSheetSummaryDto,
  toSheetWithExercisesDto,
} from './sheet.mapper';
import type { SheetRow } from './sheet.mapper';
import { WorkoutSheetsRepository } from './workout-sheets.repository';
import type { SheetHeader } from './workout-sheets.repository';

type ClientRef = Pick<Client, 'id' | 'trainerId' | 'deletedAt'>;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function isForeignKeyViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';
}

/** Workout sheets (RN07 to RN12). Ownership goes through the client of the sheet. */
@Injectable()
export class WorkoutSheetsService {
  private readonly logger = getLogger('workout-sheets');

  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: WorkoutSheetsRepository,
    private readonly exercises: ExercisesService,
    private readonly media: ExerciseMediaReader,
    private readonly policies: PolicyService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  // ---------------------------------------------------------------------------
  // Reads
  // ---------------------------------------------------------------------------

  async listOfClient(
    user: UserPrincipal,
    clientId: string,
    query: { status?: SheetDto['status']; cursor?: string; limit: number },
  ): Promise<SheetPage> {
    const db = this.prisma.forTenant(this.requireTenant(user));
    const client = await this.requireClient(db, clientId);
    this.policies.requireClientRead(user, client);
    const page = await this.repository.list(db, { ...query, clientId });
    return { items: page.rows.map(toSheetSummaryDto), nextCursor: page.nextCursor };
  }

  /** Every sheet the user can read: all of the tenant with `client:read:tenant`, else of the own clients. */
  async listAll(user: UserPrincipal, query: ListAllSheetsQuery): Promise<SheetPage> {
    const db = this.prisma.forTenant(this.requireTenant(user));
    const tenantWide = this.policies.has(user, 'client:read:tenant');
    const page = await this.repository.list(db, {
      ...query,
      ...(tenantWide ? {} : { trainerId: user.userId }),
    });
    return { items: page.rows.map(toSheetSummaryDto), nextCursor: page.nextCursor };
  }

  async get(user: UserPrincipal, sheetId: string): Promise<SheetDto> {
    const db = this.prisma.forTenant(this.requireTenant(user));
    const { sheet } = await this.requireReadable(db, user, sheetId);
    return toSheetDto(sheet);
  }

  async getFull(user: UserPrincipal, sheetId: string): Promise<SheetWithExercises> {
    const db = this.prisma.forTenant(this.requireTenant(user));
    const { sheet } = await this.requireReadable(db, user, sheetId);
    const ids = exerciseIdsOf(sheet);
    const rows = ids.length > 0 ? await db.exercise.findMany({ where: { id: { in: ids } } }) : [];
    // RN41: an archived sheet also shows the current media of its exercises (one query for all).
    const media = await this.media.resolvedByExercise(db, ids);
    return toSheetWithExercisesDto(sheet, rows, media);
  }

  // ---------------------------------------------------------------------------
  // Writes
  // ---------------------------------------------------------------------------

  /** Creates a DRAFT with its workouts and items (RN10). Every exercise must be visible to the tenant. */
  async create(
    user: UserPrincipal,
    clientId: string,
    input: CreateSheetRequest,
  ): Promise<SheetDto> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const client = await this.requireClient(db, clientId);
    this.requireClientWrite(user, client);
    const workouts = normalizeWorkoutOrders(input.workouts);
    await this.exercises.assertVisible(db, exerciseIdsOfInput(workouts));
    const row = await db.$transaction((tx) =>
      this.repository.create(tx, tenantId, {
        clientId,
        trainerId: user.userId,
        header: headerOf(input),
        workouts,
        keepIds: true,
      }),
    );
    this.logger.info({ tenantId, sheetId: row.id }, 'sheet created');
    return toSheetDto(row);
  }

  /**
   * Full replace of a DRAFT or ACTIVE sheet with optimistic concurrency (409 `VERSION_CONFLICT`).
   * An ARCHIVED sheet is read only (RN11, 409 `SHEET_READ_ONLY`).
   */
  async update(user: UserPrincipal, sheetId: string, input: UpdateSheetRequest): Promise<SheetDto> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const { sheet } = await this.requireWritable(db, user, sheetId);
    if (sheet.status === 'ARCHIVED')
      throw new ConflictError('Archived sheets are read only', 'SHEET_READ_ONLY');
    if (sheet.version !== input.version)
      throw new ConflictError('The sheet changed since you read it', 'VERSION_CONFLICT');
    const workouts = normalizeWorkoutOrders(input.workouts);
    await this.exercises.assertVisible(
      db,
      exerciseIdsOfInput(workouts),
      new Set(exerciseIdsOf(sheet)),
    );
    try {
      await db.$transaction(async (tx) => {
        const fresh = await this.repository.updateHeader(
          tx,
          sheetId,
          input.version,
          headerOf(input),
        );
        if (!fresh)
          throw new ConflictError('The sheet changed since you read it', 'VERSION_CONFLICT');
        await this.repository.replaceWorkouts(tx, tenantId, sheetId, workouts);
      });
    } catch (error) {
      if (isForeignKeyViolation(error))
        throw new ConflictError('A workout with logged sessions cannot be removed');
      throw error;
    }
    return toSheetDto(await this.requireRow(db, sheetId));
  }

  /**
   * RN08 and RN09 in ONE transaction: a row lock on the client serializes the activations, the current
   * ACTIVE sheet becomes ARCHIVED, the candidate becomes ACTIVE. The partial unique index is the last
   * barrier: its violation answers 409.
   */
  async activate(user: UserPrincipal, sheetId: string): Promise<SheetDto> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const { sheet } = await this.requireWritable(db, user, sheetId);
    this.policies.require(user, 'sheet:activate');
    const now = this.clock.now();
    try {
      await db.$transaction(async (tx) => {
        const locked = await this.repository.lockClient(tx, sheet.clientId);
        if (!locked) throw new NotFoundError('Client not found');
        const candidate = await this.requireRow(tx, sheetId);
        const current = await this.repository.findActiveOfClient(tx, candidate.clientId);
        const plan = planActivation(current, {
          id: candidate.id,
          clientId: candidate.clientId,
          status: candidate.status,
          workoutSizes: candidate.workouts.map((w) => w.items.length),
        });
        for (const transition of plan.transitions) {
          if (transition.to === 'ARCHIVED')
            await this.repository.setStatus(tx, transition.sheetId, {
              status: 'ARCHIVED',
              archivedAt: now,
            });
          else if (transition.to === 'ACTIVE')
            await this.repository.setStatus(tx, transition.sheetId, {
              status: 'ACTIVE',
              activatedAt: now,
            });
        }
        await this.audit.record(
          {
            tenantId,
            actorType: 'USER',
            actorId: user.userId,
            action: 'sheet.activate',
            targetId: sheetId,
            reason: current ? `archived:${current.id}` : null,
          },
          tx,
        );
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        this.logger.warn(
          { tenantId, sheetId },
          'concurrent activation refused by the unique index',
        );
        throw new ConflictError('The client already has an active sheet');
      }
      throw error;
    }
    this.logger.info({ tenantId, sheetId }, 'sheet activated');
    return toSheetDto(await this.requireRow(db, sheetId));
  }

  /** Archives an ACTIVE sheet. The client then has no active sheet (RN18 empty state). */
  async archive(user: UserPrincipal, sheetId: string): Promise<SheetDto> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const { sheet } = await this.requireWritable(db, user, sheetId);
    this.policies.require(user, 'sheet:activate');
    if (sheet.status === 'ARCHIVED')
      throw new ConflictError('Sheet is already archived', 'SHEET_READ_ONLY');
    if (sheet.status !== 'ACTIVE')
      throw new ConflictError('Only an active sheet can be archived', 'SHEET_NOT_ACTIVE');
    await db.$transaction(async (tx) => {
      const archived = await this.repository.archiveIfActive(tx, sheetId, this.clock.now());
      if (!archived) {
        this.logger.warn({ tenantId, sheetId }, 'concurrent status change refused the archive');
        throw new ConflictError('Only an active sheet can be archived', 'SHEET_NOT_ACTIVE');
      }
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'sheet.archive',
          targetId: sheetId,
        },
        tx,
      );
    });
    return toSheetDto(await this.requireRow(db, sheetId));
  }

  /** RN12: copies the sheet as an independent DRAFT, for the same or another client of the tenant. */
  async duplicate(
    user: UserPrincipal,
    sheetId: string,
    targetClientId?: string,
  ): Promise<SheetDto> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const { sheet, client } = await this.requireReadable(db, user, sheetId);
    const target =
      targetClientId && targetClientId !== client.id
        ? await this.requireClient(db, targetClientId)
        : client;
    this.requireClientWrite(user, target);
    const workouts: WorkoutInput[] = sheet.workouts.map((w) => ({
      name: w.name,
      order: w.order,
      items: w.items.map((i) => ({
        exerciseId: i.exerciseId,
        order: i.order,
        sets: i.sets,
        reps: i.reps,
        load: i.load ?? undefined,
        restSeconds: i.restSeconds ?? undefined,
        notes: i.notes ?? undefined,
      })),
    }));
    const row = await db.$transaction((tx) =>
      this.repository.create(tx, tenantId, {
        clientId: target.id,
        trainerId: user.userId,
        header: { name: sheet.name, goal: sheet.goal, validUntil: null },
        workouts,
        copiedFromId: sheet.id,
        keepIds: false,
      }),
    );
    this.logger.info({ tenantId, sheetId: row.id, copiedFromId: sheet.id }, 'sheet duplicated');
    return toSheetDto(row);
  }

  /** Only a DRAFT can be deleted (hard delete, cascade). ACTIVE and ARCHIVED sheets are history. */
  async remove(user: UserPrincipal, sheetId: string): Promise<void> {
    const tenantId = this.requireTenant(user);
    const db = this.prisma.forTenant(tenantId);
    const { sheet } = await this.requireWritable(db, user, sheetId);
    if (sheet.status === 'ARCHIVED')
      throw new ConflictError('Archived sheets are read only', 'SHEET_READ_ONLY');
    if (sheet.status === 'ACTIVE') throw new ConflictError('Archive the active sheet first');
    await db.$transaction(async (tx) => {
      await this.repository.delete(tx, sheetId);
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: user.userId,
          action: 'sheet.delete',
          targetId: sheetId,
        },
        tx,
      );
    });
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private requireTenant(user: UserPrincipal): string {
    if (!user.tenantId) throw new ForbiddenError('No active tenant');
    return user.tenantId;
  }

  private async requireClient(db: TenantTx, clientId: string): Promise<ClientRef> {
    const client = await db.client.findUnique({
      where: { id: clientId },
      select: { id: true, trainerId: true, deletedAt: true },
    });
    if (!client || client.deletedAt) throw new NotFoundError('Client not found');
    return client;
  }

  private requireClientWrite(user: UserPrincipal, client: ClientRef): void {
    if (!this.policies.canManageOwned(user, client, 'client:read:tenant'))
      throw new ForbiddenError('Client is not under your responsibility');
  }

  private async requireRow(db: TenantTx, sheetId: string): Promise<SheetRow> {
    const sheet = await this.repository.findById(db, sheetId);
    if (!sheet) throw new NotFoundError('Sheet not found');
    return sheet;
  }

  private async requireReadable(
    db: TenantTx,
    user: UserPrincipal,
    sheetId: string,
  ): Promise<{ sheet: SheetRow; client: ClientRef }> {
    const sheet = await this.requireRow(db, sheetId);
    const client = await this.requireClient(db, sheet.clientId);
    this.policies.requireClientRead(user, client);
    return { sheet, client };
  }

  private async requireWritable(
    db: TenantTx,
    user: UserPrincipal,
    sheetId: string,
  ): Promise<{ sheet: SheetRow; client: ClientRef }> {
    const sheet = await this.requireRow(db, sheetId);
    const client = await this.requireClient(db, sheet.clientId);
    this.requireClientWrite(user, client);
    return { sheet, client };
  }
}

function headerOf(input: CreateSheetRequest): SheetHeader {
  return {
    name: input.name,
    goal: input.goal ?? null,
    validUntil: input.validUntil ? new Date(`${input.validUntil}T00:00:00.000Z`) : null,
  };
}

function exerciseIdsOfInput(workouts: WorkoutInput[]): string[] {
  return workouts.flatMap((w) => w.items.map((i) => i.exerciseId));
}
