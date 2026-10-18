import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import { PolicyService } from '../authz/policies';
import type { UserPrincipal } from '../authz/principal';
import { Clock } from '../common/clock';
import { ConflictError, ForbiddenError, ValidationError } from '../common/errors/domain-error';
import type { ExerciseMediaReader } from '../exercise-media/exercise-media.reader';
import type { ExercisesService } from '../exercises/exercises.service';
import { Prisma } from '../generated/prisma/client';
import type { PrismaService, TenantTx } from '../tenancy/prisma.service';
import type { SheetRow } from './sheet.mapper';
import type { WorkoutSheetsRepository } from './workout-sheets.repository';
import { WorkoutSheetsService } from './workout-sheets.service';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const TRAINER = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f03';
const OTHER_TRAINER = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f04';
const CLIENT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02';
const OTHER_CLIENT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f05';
const EX = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71';
const NOW = new Date('2026-10-17T12:00:00.000Z');

const trainer: UserPrincipal = {
  kind: 'user',
  userId: TRAINER,
  tenantId: TENANT,
  roleIds: [],
  roleKeys: ['TRAINER'],
  permissions: new Set(['client:read:own', 'client:write', 'sheet:write', 'sheet:activate']),
  isPlatform: false,
};

let seq = 0;
const uuid = () => `6f1c2e3a-5b7d-4c8e-9f0a-${String(++seq).padStart(12, '0')}`;

function sheet(overrides: Partial<SheetRow> = {}): SheetRow {
  const id = overrides.id ?? uuid();
  return {
    id,
    tenantId: TENANT,
    clientId: CLIENT,
    trainerId: TRAINER,
    name: 'Hipertrofia',
    goal: null,
    status: 'DRAFT',
    activatedAt: null,
    archivedAt: null,
    validUntil: null,
    copiedFromId: null,
    version: 1,
    createdAt: NOW,
    updatedAt: NOW,
    workouts: [
      {
        id: uuid(),
        tenantId: TENANT,
        sheetId: id,
        name: 'Treino A',
        order: 0,
        items: [
          {
            id: uuid(),
            tenantId: TENANT,
            workoutId: 'w',
            exerciseId: EX,
            order: 0,
            sets: 3,
            reps: '10',
            load: null,
            restSeconds: null,
            notes: null,
          },
        ],
      },
    ],
    ...overrides,
  } as SheetRow;
}

/** In-memory store of the sheets. The fake repository changes the rows as the real one does. */
function setup(rows: SheetRow[], clients = [{ id: CLIENT, trainerId: TRAINER, deletedAt: null }]) {
  const store = new Map(rows.map((row) => [row.id, row]));
  const tx = {
    client: {
      // `findClientRefOrThrow`: the visible clients only (`deletedAt: null` in the query).
      findFirst: vi.fn(
        async ({ where }: { where: { id: string } }) =>
          clients.find((c) => c.id === where.id && c.deletedAt === null) ?? null,
      ),
    },
    exercise: { findMany: vi.fn(async () => []) },
  };
  const db = {
    ...tx,
    $transaction: vi.fn(async (fn: (inner: TenantTx) => Promise<unknown>) =>
      fn(tx as unknown as TenantTx),
    ),
  };
  const repository = {
    findById: vi.fn(async (_db: TenantTx, id: string) => store.get(id) ?? null),
    findActiveOfClient: vi.fn(
      async (_db: TenantTx, clientId: string) =>
        [...store.values()].find((s) => s.clientId === clientId && s.status === 'ACTIVE') ?? null,
    ),
    lockClient: vi.fn(async () => true),
    setStatus: vi.fn(async (_db: TenantTx, id: string, data: Partial<SheetRow>) => {
      store.set(id, { ...store.get(id)!, ...data });
    }),
    archiveIfActive: vi.fn(async (_db: TenantTx, id: string, archivedAt: Date) => {
      const row = store.get(id);
      if (row?.status !== 'ACTIVE') return false;
      store.set(id, { ...row, status: 'ARCHIVED', archivedAt });
      return true;
    }),
    create: vi.fn(
      async (
        _db: TenantTx,
        _tenantId: string,
        input: { clientId: string; header: { name: string }; copiedFromId?: string },
      ) => {
        const row = sheet({
          clientId: input.clientId,
          name: input.header.name,
          copiedFromId: input.copiedFromId ?? null,
        });
        store.set(row.id, row);
        return row;
      },
    ),
    updateHeader: vi.fn(async () => ({ id: 'fresh' })),
    replaceWorkouts: vi.fn(async () => undefined),
    delete: vi.fn(async (_db: TenantTx, id: string) => {
      store.delete(id);
      return { id };
    }),
  };
  const exercises = { assertVisible: vi.fn(async () => new Map()) };
  const audit = { record: vi.fn(async () => ({ id: 'audit' })) };
  const clock = new Clock();
  vi.spyOn(clock, 'now').mockReturnValue(NOW);
  const service = new WorkoutSheetsService(
    { forTenant: () => db } as unknown as PrismaService,
    repository as unknown as WorkoutSheetsRepository,
    exercises as unknown as ExercisesService,
    { resolvedByExercise: vi.fn(async () => new Map()) } as unknown as ExerciseMediaReader,
    new PolicyService(),
    audit as unknown as AuditService,
    clock,
  );
  return { service, store, repository, exercises, audit };
}

const updateOf = (row: SheetRow, version = row.version) => ({
  name: `${row.name} editada`,
  version,
  workouts: row.workouts.map((w) => ({
    name: w.name,
    order: w.order,
    items: w.items.map((i) => ({
      exerciseId: i.exerciseId,
      order: i.order,
      sets: i.sets,
      reps: i.reps,
    })),
  })),
});

describe('WorkoutSheetsService', () => {
  describe('activate (RN08, RN09)', () => {
    it('archives the current active sheet and activates the candidate in one transaction', async () => {
      const current = sheet({ status: 'ACTIVE', activatedAt: NOW });
      const candidate = sheet({ name: 'Força' });
      const { service, store, audit } = setup([current, candidate]);

      const dto = await service.activate(trainer, candidate.id);

      expect(dto.status).toBe('ACTIVE');
      expect(store.get(current.id)?.status).toBe('ARCHIVED');
      expect(store.get(current.id)?.archivedAt).toEqual(NOW);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'sheet.activate', reason: `archived:${current.id}` }),
        expect.anything(),
      );
    });

    it('refuses a draft with an empty workout (400) and changes nothing', async () => {
      const current = sheet({ status: 'ACTIVE' });
      const empty = sheet();
      empty.workouts[0]!.items = [];
      const { service, store } = setup([current, empty]);

      await expect(service.activate(trainer, empty.id)).rejects.toBeInstanceOf(ValidationError);
      expect(store.get(current.id)?.status).toBe('ACTIVE');
    });

    it('maps a unique index violation to 409 (concurrent activation)', async () => {
      const candidate = sheet();
      const { service, repository } = setup([candidate]);
      repository.setStatus.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: '7' }),
      );
      await expect(service.activate(trainer, candidate.id)).rejects.toBeInstanceOf(ConflictError);
    });

    it('refuses a trainer without sheet:activate (403)', async () => {
      const candidate = sheet();
      const { service } = setup([candidate]);
      const noActivate = { ...trainer, permissions: new Set(['client:read:own', 'client:write']) };
      await expect(service.activate(noActivate, candidate.id)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });
  });

  describe('update (RN11)', () => {
    it('refuses an archived sheet with SHEET_READ_ONLY', async () => {
      const archived = sheet({ status: 'ARCHIVED', archivedAt: NOW });
      const { service, repository } = setup([archived]);
      const error = await service.update(trainer, archived.id, updateOf(archived)).catch((e) => e);
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as ConflictError).code).toBe('SHEET_READ_ONLY');
      expect(repository.updateHeader).not.toHaveBeenCalled();
    });

    it('refuses a stale version with VERSION_CONFLICT', async () => {
      const row = sheet({ version: 3 });
      const { service } = setup([row]);
      const error = await service.update(trainer, row.id, updateOf(row, 2)).catch((e) => e);
      expect((error as ConflictError).code).toBe('VERSION_CONFLICT');
    });

    it('accepts the inactive exercises that the sheet already references', async () => {
      const row = sheet();
      const { service, exercises } = setup([row]);
      await service.update(trainer, row.id, updateOf(row));
      expect(exercises.assertVisible).toHaveBeenCalledWith(expect.anything(), [EX], new Set([EX]));
    });

    it('refuses the sheet of a client of another trainer (403)', async () => {
      const row = sheet();
      const { service } = setup([row], [{ id: CLIENT, trainerId: OTHER_TRAINER, deletedAt: null }]);
      await expect(service.update(trainer, row.id, updateOf(row))).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });
  });

  describe('duplicate (RN12)', () => {
    it('copies the sheet as a draft for another client and keeps the source', async () => {
      const source = sheet({ status: 'ACTIVE' });
      const { service, store, repository } = setup(
        [source],
        [
          { id: CLIENT, trainerId: TRAINER, deletedAt: null },
          { id: OTHER_CLIENT, trainerId: TRAINER, deletedAt: null },
        ],
      );
      const copy = await service.duplicate(trainer, source.id, OTHER_CLIENT);
      expect(copy.status).toBe('DRAFT');
      expect(copy.clientId).toBe(OTHER_CLIENT);
      expect(copy.copiedFromId).toBe(source.id);
      expect(store.get(source.id)?.status).toBe('ACTIVE');
      expect(repository.create).toHaveBeenCalledWith(
        expect.anything(),
        TENANT,
        expect.objectContaining({ keepIds: false, copiedFromId: source.id }),
      );
    });
  });

  describe('archive and remove', () => {
    it('refuses to archive a draft with SHEET_NOT_ACTIVE', async () => {
      const row = sheet();
      const { service } = setup([row]);
      const error = await service.archive(trainer, row.id).catch((e) => e);
      expect((error as ConflictError).code).toBe('SHEET_NOT_ACTIVE');
    });

    it('archives an active sheet with an audit row', async () => {
      const row = sheet({ status: 'ACTIVE' });
      const { service, audit } = setup([row]);
      const dto = await service.archive(trainer, row.id);
      expect(dto.status).toBe('ARCHIVED');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'sheet.archive' }),
        expect.anything(),
      );
    });

    it('A13: refuses the archive when a concurrent request changed the sheet after the read', async () => {
      const row = sheet({ status: 'ACTIVE' });
      const { service, repository, audit } = setup([row]);
      // The status guard of the write finds no ACTIVE row: a concurrent archive was first.
      repository.archiveIfActive.mockResolvedValueOnce(false);
      const error = await service.archive(trainer, row.id).catch((e) => e);
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as ConflictError).code).toBe('SHEET_NOT_ACTIVE');
      expect(repository.setStatus).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('deletes only a draft', async () => {
      const active = sheet({ status: 'ACTIVE' });
      const draft = sheet();
      const { service, store } = setup([active, draft]);
      await expect(service.remove(trainer, active.id)).rejects.toBeInstanceOf(ConflictError);
      await service.remove(trainer, draft.id);
      expect(store.has(draft.id)).toBe(false);
      expect(store.has(active.id)).toBe(true);
    });
  });
});
