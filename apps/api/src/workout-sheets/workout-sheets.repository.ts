import { Injectable } from '@nestjs/common';
import type { SheetStatus, WorkoutInput } from '@personallife/contracts';
import { ValidationError } from '../common/errors/domain-error';
import type { Prisma } from '../generated/prisma/client';
import type { TenantTx } from '../tenancy/prisma.service';
import { decodeCursor, encodeCursor } from '../exercises/cursor';
import type { SheetRow, SheetSummaryRow } from './sheet.mapper';

/** Workouts and items ordered by `order`, as the mapper expects. */
export const SHEET_INCLUDE = {
  workouts: {
    orderBy: { order: 'asc' },
    include: { items: { orderBy: { order: 'asc' } } },
  },
} satisfies Prisma.WorkoutSheetInclude;

const SUMMARY_INCLUDE = {
  _count: { select: { workouts: true } },
} satisfies Prisma.WorkoutSheetInclude;

export interface SheetListFilter {
  clientId?: string;
  status?: SheetStatus;
  /** Restricts to the clients of one trainer (policy `:own`). */
  trainerId?: string;
  cursor?: string;
  limit: number;
}

export interface SheetListPage {
  rows: SheetSummaryRow[];
  nextCursor: string | null;
}

export interface SheetHeader {
  name: string;
  goal: string | null;
  validUntil: Date | null;
}

/** Data access of the sheets. Every method receives the tenant-scoped client or transaction. */
@Injectable()
export class WorkoutSheetsRepository {
  findById(db: TenantTx, id: string): Promise<SheetRow | null> {
    return db.workoutSheet.findUnique({ where: { id }, include: SHEET_INCLUDE });
  }

  findActiveOfClient(db: TenantTx, clientId: string): Promise<SheetRow | null> {
    return db.workoutSheet.findFirst({
      where: { clientId, status: 'ACTIVE' },
      include: SHEET_INCLUDE,
    });
  }

  /**
   * Page of summaries: the ACTIVE sheet first (only on the first page), then the other sheets by
   * `createdAt desc, id desc`. The cursor holds the keys of the last non-active row.
   */
  async list(db: TenantTx, filter: SheetListFilter): Promise<SheetListPage> {
    const base: Prisma.WorkoutSheetWhereInput = {};
    if (filter.clientId) base.clientId = filter.clientId;
    if (filter.trainerId) base.client = { trainerId: filter.trainerId };
    const rows: SheetSummaryRow[] = [];
    if (!filter.cursor && filter.clientId && (!filter.status || filter.status === 'ACTIVE')) {
      const active = await db.workoutSheet.findFirst({
        where: { ...base, status: 'ACTIVE' },
        include: SUMMARY_INCLUDE,
      });
      if (active) rows.push(active);
      if (filter.status === 'ACTIVE') return { rows, nextCursor: null };
    }
    const and: Prisma.WorkoutSheetWhereInput[] = [base];
    if (filter.status) and.push({ status: filter.status });
    else if (filter.clientId) and.push({ status: { not: 'ACTIVE' } });
    if (filter.cursor) {
      const { c, i } = decodeCursor(filter.cursor, ['c', 'i'] as const);
      const createdAt = new Date(c);
      if (Number.isNaN(createdAt.getTime()))
        throw new ValidationError('Invalid cursor', [
          { path: 'cursor', message: 'Malformed date' },
        ]);
      and.push({ OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: i } }] });
    }
    const page = await db.workoutSheet.findMany({
      where: { AND: and },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: filter.limit + 1,
      include: SUMMARY_INCLUDE,
    });
    const items = page.slice(0, filter.limit);
    const last = items[items.length - 1];
    rows.push(...items);
    const nextCursor =
      page.length > filter.limit && last
        ? encodeCursor({ c: last.createdAt.toISOString(), i: last.id })
        : null;
    return { rows, nextCursor };
  }

  create(
    db: TenantTx,
    tenantId: string,
    input: {
      clientId: string;
      trainerId: string;
      header: SheetHeader;
      workouts: WorkoutInput[];
      copiedFromId?: string | null;
      /** True when the ids of the workouts and items must be kept (update). False gives new ids (duplicate). */
      keepIds: boolean;
    },
  ): Promise<SheetRow> {
    return db.workoutSheet.create({
      data: {
        tenantId,
        clientId: input.clientId,
        trainerId: input.trainerId,
        name: input.header.name,
        goal: input.header.goal,
        validUntil: input.header.validUntil,
        copiedFromId: input.copiedFromId ?? null,
        workouts: { create: input.workouts.map((w) => workoutCreate(tenantId, w, input.keepIds)) },
      },
      include: SHEET_INCLUDE,
    });
  }

  /**
   * Full replace inside one transaction. Workouts keep their id when the client sends it (a logged
   * training session references the workout), so the replace is a diff: delete the missing ones, update
   * the kept ones, create the new ones. The orders of the kept workouts pass through negative values so
   * the unique key `(sheetId, order)` never collides during the shuffle. Items are recreated.
   */
  async replaceWorkouts(
    tx: TenantTx,
    tenantId: string,
    sheetId: string,
    workouts: WorkoutInput[],
  ): Promise<void> {
    const existing = await tx.workout.findMany({ where: { sheetId }, select: { id: true } });
    const existingIds = new Set(existing.map((w) => w.id));
    const keptIds = new Set(
      workouts
        .map((w) => w.id)
        .filter((id): id is string => id !== undefined && existingIds.has(id)),
    );
    await tx.workout.deleteMany({ where: { sheetId, id: { notIn: [...keptIds] } } });
    const kept = workouts.filter((w) => w.id !== undefined && keptIds.has(w.id));
    for (const [index, workout] of kept.entries()) {
      await tx.workout.update({ where: { id: workout.id! }, data: { order: -1 - index } });
    }
    for (const workout of kept) {
      await tx.workoutExercise.deleteMany({ where: { workoutId: workout.id! } });
      await tx.workout.update({
        where: { id: workout.id! },
        data: {
          name: workout.name,
          order: workout.order,
          items: { create: workout.items.map((item) => itemCreate(tenantId, item, true)) },
        },
      });
    }
    for (const workout of workouts) {
      if (workout.id !== undefined && keptIds.has(workout.id)) continue;
      await tx.workout.create({
        data: { ...workoutCreate(tenantId, workout, true), sheetId },
      });
    }
  }

  /** Updates the header and bumps the version only when `expectedVersion` still matches. */
  async updateHeader(
    tx: TenantTx,
    sheetId: string,
    expectedVersion: number,
    header: SheetHeader,
  ): Promise<boolean> {
    const result = await tx.workoutSheet.updateMany({
      where: { id: sheetId, version: expectedVersion },
      data: { ...header, version: { increment: 1 } },
    });
    return result.count === 1;
  }

  setStatus(
    tx: TenantTx,
    sheetId: string,
    data: Prisma.WorkoutSheetUncheckedUpdateInput,
  ): Promise<{ id: string }> {
    return tx.workoutSheet.update({
      where: { id: sheetId },
      data: { ...data, version: { increment: 1 } },
      select: { id: true },
    });
  }

  /**
   * Archives the sheet only when it is still ACTIVE (review finding A13: the status guard is in the write).
   * Returns false when a concurrent request changed the status first.
   */
  async archiveIfActive(tx: TenantTx, sheetId: string, archivedAt: Date): Promise<boolean> {
    const result = await tx.workoutSheet.updateMany({
      where: { id: sheetId, status: 'ACTIVE' },
      data: { status: 'ARCHIVED', archivedAt, version: { increment: 1 } },
    });
    return result.count === 1;
  }

  delete(db: TenantTx, sheetId: string): Promise<{ id: string }> {
    return db.workoutSheet.delete({ where: { id: sheetId }, select: { id: true } });
  }

  /** Row lock on the client: serializes the activations of one client (RN08 under concurrency). */
  async lockClient(tx: TenantTx, clientId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "clients" WHERE id = ${clientId}::uuid FOR UPDATE`;
    return rows.length === 1;
  }
}

function workoutCreate(
  tenantId: string,
  workout: WorkoutInput,
  keepIds: boolean,
): Prisma.WorkoutUncheckedCreateWithoutSheetInput {
  return {
    ...(keepIds && workout.id ? { id: workout.id } : {}),
    tenantId,
    name: workout.name,
    order: workout.order,
    items: { create: workout.items.map((item) => itemCreate(tenantId, item, keepIds)) },
  };
}

function itemCreate(
  tenantId: string,
  item: WorkoutInput['items'][number],
  keepIds: boolean,
): Prisma.WorkoutExerciseUncheckedCreateWithoutWorkoutInput {
  return {
    ...(keepIds && item.id ? { id: item.id } : {}),
    tenantId,
    exerciseId: item.exerciseId,
    order: item.order,
    sets: item.sets,
    reps: item.reps,
    load: item.load ?? null,
    restSeconds: item.restSeconds ?? null,
    notes: item.notes ?? null,
  };
}
