import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../common/errors/domain-error';
import type { Exercise } from '../generated/prisma/client';
import type { PrismaService, TenantTx } from '../tenancy/prisma.service';
import type { ExercisesRepository } from './exercises.repository';
import { ExercisesService } from './exercises.service';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const PLATFORM_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71';
const TENANT_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f72';
const INACTIVE_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f73';

const user: UserPrincipal = {
  kind: 'user',
  userId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f03',
  tenantId: TENANT,
  roleIds: [],
  roleKeys: ['TRAINER'],
  permissions: new Set(['exercise:read', 'exercise:write']),
  isPlatform: false,
};

function exercise(overrides: Partial<Exercise>): Exercise {
  return {
    id: TENANT_ID,
    tenantId: TENANT,
    name: 'Agachamento na caixa',
    category: 'STRENGTH',
    level: null,
    force: null,
    mechanic: null,
    equipment: null,
    primaryMuscles: ['QUADRICEPS'],
    secondaryMuscles: [],
    instructions: [],
    mediaUrl: null,
    nameEn: null,
    tips: [],
    tags: [],
    met: null,
    isUnilateral: false,
    source: 'TENANT',
    sourceId: null,
    active: true,
    createdAt: new Date('2026-10-17T12:00:00.000Z'),
    updatedAt: new Date('2026-10-17T12:00:00.000Z'),
    ...overrides,
  } as Exercise;
}

function setup(rows: Exercise[], references = 0) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const db = {} as TenantTx;
  const repository = {
    list: vi.fn(async () => ({ rows, nextCursor: null })),
    findById: vi.fn(async (_db: TenantTx, id: string) => byId.get(id) ?? null),
    findByIds: vi.fn(async (_db: TenantTx, ids: string[]) =>
      ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])),
    ),
    create: vi.fn(async (_db: TenantTx, input: { name: string }) => exercise({ name: input.name })),
    update: vi.fn(async (_db: TenantTx, id: string, input: { name: string }) =>
      exercise({ id, name: input.name }),
    ),
    deactivate: vi.fn(async (_db: TenantTx, id: string) => exercise({ id, active: false })),
    countReferences: vi.fn(async () => references),
  };
  const audit = { record: vi.fn(async () => ({ id: 'audit' })) };
  const prisma = { forTenant: vi.fn(() => db) };
  const service = new ExercisesService(
    prisma as unknown as PrismaService,
    repository as unknown as ExercisesRepository,
    audit as unknown as AuditService,
  );
  return { service, repository, audit, prisma, db };
}

const platformRow = exercise({
  id: PLATFORM_ID,
  tenantId: null,
  name: 'Abdominal',
  source: 'FREE_EXERCISE_DB',
});
const tenantRow = exercise({});

describe('ExercisesService', () => {
  it('lists through the tenant-scoped client and maps the rows', async () => {
    const { service, prisma } = setup([platformRow, tenantRow]);
    const page = await service.list(user, { limit: 20, scope: 'all' } as never);
    expect(prisma.forTenant).toHaveBeenCalledWith(TENANT);
    expect(page.items.map((e) => e.id)).toEqual([PLATFORM_ID, TENANT_ID]);
    expect(page.items[0]?.tenantId).toBeNull();
    expect(page.nextCursor).toBeNull();
  });

  it('refuses a user without an active tenant (403)', async () => {
    const { service } = setup([]);
    await expect(service.list({ ...user, tenantId: null }, {} as never)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('answers 404 for an unknown exercise', async () => {
    const { service } = setup([]);
    await expect(service.get(user, TENANT_ID)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuses an update of a platform row (403) and does not write', async () => {
    const { service, repository } = setup([platformRow]);
    await expect(
      service.update(user, PLATFORM_ID, { name: 'Renomeado' } as never),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('updates a tenant row', async () => {
    const { service } = setup([tenantRow]);
    const dto = await service.update(user, TENANT_ID, { name: 'Novo nome' } as never);
    expect(dto.name).toBe('Novo nome');
  });

  it('refuses the removal of a platform row (403)', async () => {
    const { service, repository } = setup([platformRow]);
    await expect(service.remove(user, PLATFORM_ID)).rejects.toBeInstanceOf(ForbiddenError);
    expect(repository.deactivate).not.toHaveBeenCalled();
  });

  it('refuses the removal of an exercise that a sheet references (409)', async () => {
    const { service, repository, audit } = setup([tenantRow], 2);
    await expect(service.remove(user, TENANT_ID)).rejects.toBeInstanceOf(ConflictError);
    expect(repository.deactivate).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('deactivates a tenant row and writes the audit row', async () => {
    const { service, repository, audit } = setup([tenantRow]);
    await service.remove(user, TENANT_ID);
    expect(repository.deactivate).toHaveBeenCalledWith(expect.anything(), TENANT_ID);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'exercise.deactivate', targetId: TENANT_ID }),
    );
  });

  it('does nothing when the exercise is already inactive (idempotent)', async () => {
    const { service, repository, audit } = setup([exercise({ active: false })]);
    await service.remove(user, TENANT_ID);
    expect(repository.deactivate).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  describe('assertVisible', () => {
    const inactive = exercise({ id: INACTIVE_ID, active: false });

    it('returns the visible rows by id', async () => {
      const { service, db } = setup([platformRow, tenantRow]);
      const rows = await service.assertVisible(db, [PLATFORM_ID, TENANT_ID, PLATFORM_ID]);
      expect([...rows.keys()].sort()).toEqual([PLATFORM_ID, TENANT_ID].sort());
    });

    it('lists every unknown or inactive id in one validation error', async () => {
      const { service, db } = setup([inactive]);
      const error = await service
        .assertVisible(db, [TENANT_ID, INACTIVE_ID])
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).extensions).toMatchObject({
        errors: [
          { path: `exerciseId:${TENANT_ID}`, message: 'Exercise not found' },
          { path: `exerciseId:${INACTIVE_ID}`, message: 'Exercise is inactive' },
        ],
      });
    });

    it('accepts an inactive id that the sheet already references', async () => {
      const { service, db } = setup([inactive]);
      const rows = await service.assertVisible(db, [INACTIVE_ID], new Set([INACTIVE_ID]));
      expect(rows.get(INACTIVE_ID)?.active).toBe(false);
    });
  });
});
