import { Injectable } from '@nestjs/common';
import type { ListExercisesQuery, SaveExerciseRequest } from '@personallife/contracts';
import type { Exercise, Prisma } from '../generated/prisma/client';
import type { TenantTx } from '../tenancy/prisma.service';
import { NAME_ID_CURSOR, keysetPage } from '../common/pagination/keyset-cursor';
import { savedExerciseFields } from './exercise.mapper';
import { exerciseSearchWhere } from './exercise-search';

export interface ExerciseListPage {
  rows: Exercise[];
  nextCursor: string | null;
}

/**
 * Exercise rows: platform rows (`tenantId IS NULL`) plus the rows of the tenant. The tenant extension
 * and the RLS policy add the visibility filter; this class only adds the search and the keyset page.
 *
 * Search: `q` matches `name` or `nameEn` without case and without accents (`exerciseSearchWhere`, R-A2,
 * patch 2 item 37). The search query reads the ids; this query keeps the filters and the keyset page.
 */
@Injectable()
export class ExercisesRepository {
  async list(db: TenantTx, tenantId: string, query: ListExercisesQuery): Promise<ExerciseListPage> {
    const and: Prisma.ExerciseWhereInput[] = [];
    if (query.scope === 'platform') and.push({ tenantId: null });
    if (query.scope === 'tenant') and.push({ tenantId });
    if (!query.includeInactive) and.push({ active: true });
    if (query.q) and.push(await exerciseSearchWhere(db, query.q, { tenantId }));
    if (query.category) and.push({ category: query.category });
    if (query.level) and.push({ level: query.level });
    if (query.equipment) and.push({ equipment: query.equipment });
    if (query.bodyPart) and.push({ bodyPart: query.bodyPart });
    if (query.muscle)
      and.push({
        OR: [
          { primaryMuscles: { has: query.muscle } },
          { secondaryMuscles: { has: query.muscle } },
        ],
      });
    if (query.cursor) {
      const after = NAME_ID_CURSOR.decode(query.cursor);
      and.push({ OR: [{ name: { gt: after.name } }, { name: after.name, id: { gt: after.id } }] });
    }
    const rows = await db.exercise.findMany({
      where: { AND: and },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: query.limit + 1,
    });
    const page = keysetPage(rows, query.limit, (last) =>
      NAME_ID_CURSOR.encode({ name: last.name, id: last.id }),
    );
    return { rows: page.items, nextCursor: page.nextCursor };
  }

  findById(db: TenantTx, id: string): Promise<Exercise | null> {
    return db.exercise.findUnique({ where: { id } });
  }

  /** Visible rows (platform or tenant) for a set of ids, in any state. */
  findByIds(db: TenantTx, ids: string[]): Promise<Exercise[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return db.exercise.findMany({ where: { id: { in: ids } } });
  }

  /** A new row is active unless the request sends `active: false`. */
  create(db: TenantTx, input: SaveExerciseRequest): Promise<Exercise> {
    return db.exercise.create({
      data: { ...savedExerciseFields(input), active: input.active ?? true },
    });
  }

  /** An absent `active` keeps the stored value, so a save does not activate an inactive row again. */
  update(db: TenantTx, id: string, input: SaveExerciseRequest): Promise<Exercise> {
    return db.exercise.update({
      where: { id },
      data: {
        ...savedExerciseFields(input),
        ...(input.active === undefined ? {} : { active: input.active }),
      },
    });
  }

  deactivate(db: TenantTx, id: string): Promise<Exercise> {
    return db.exercise.update({ where: { id }, data: { active: false } });
  }

  /** Number of sheet items that reference the exercise, in any sheet state. */
  countReferences(db: TenantTx, exerciseId: string): Promise<number> {
    return db.workoutExercise.count({ where: { exerciseId } });
  }
}
