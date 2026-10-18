import { describe, expect, it, vi } from 'vitest';
import { PolicyService } from '../authz/policies';
import type { LinkPrincipal, UserPrincipal } from '../authz/principal';
import { Clock } from '../common/clock';
import { ForbiddenError } from '../common/errors/domain-error';
import type { PlatformConfigService } from '../common/platform-config.service';
import type { AppConfig } from '../config/app-config';
import { ExerciseMediaReader } from '../exercise-media/exercise-media.reader';
import { ExerciseMediaRepository } from '../exercise-media/exercise-media.repository';
import type { PrismaService, TenantPrisma } from '../tenancy/prisma.service';
import { strictTenantDb } from '../__tests__/strict-tenant-db';
import { SheetReadRepository } from './sheet-read.repository';
import { TrainingLogsService } from './training-logs.service';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const CLIENT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02';
const TRAINER = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f03';
const SHEET = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f10';
const NOW = new Date('2026-10-17T12:00:00.000Z');

const principal: LinkPrincipal = {
  kind: 'link',
  linkId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f20',
  linkVersion: 1,
  tenantId: TENANT,
  clientId: CLIENT,
  linkType: 'CLIENT',
  anamnesisId: null,
  scopes: ['sheet:view'],
  consentGiven: true,
};

function service(db: TenantPrisma) {
  const prisma = { forTenant: () => db } as unknown as PrismaService;
  const clock = new Clock();
  vi.spyOn(clock, 'now').mockReturnValue(NOW);
  return new TrainingLogsService(
    prisma,
    new SheetReadRepository(
      new ExerciseMediaReader(new ExerciseMediaRepository(), {
        MEDIA_ENABLED: true,
        mediaPublicBaseUrl: 'https://cdn.test/media',
      } as AppConfig),
    ),
    new PolicyService(),
    clock,
    {} as PlatformConfigService,
  );
}

describe('TrainingLogsService.linkSheet (A4)', () => {
  it('reads the sheet, the sessions, and the entitlements in one transaction', async () => {
    const sheetRow = {
      id: SHEET,
      tenantId: TENANT,
      clientId: CLIENT,
      trainerId: TRAINER,
      name: 'Hipertrofia',
      goal: null,
      status: 'ACTIVE',
      activatedAt: NOW,
      archivedAt: null,
      validUntil: null,
      copiedFromId: null,
      version: 1,
      createdAt: NOW,
      updatedAt: NOW,
      workouts: [],
    };
    const tx = {
      workoutSheet: { findFirst: vi.fn(async () => sheetRow) },
      exercise: { findMany: vi.fn(async () => []) },
      trainingSession: {
        findFirst: vi.fn(async () => null),
        findMany: vi.fn(async () => []),
      },
      clientEntitlement: {
        findMany: vi.fn(async () => [{ feature: 'POSTURE_ASSESSMENT', enabled: true }]),
      },
    };
    const { db, transactions } = strictTenantDb(TENANT, tx);

    const result = await service(db).linkSheet(principal);

    expect(transactions).toHaveBeenCalledTimes(1);
    expect(result.sheet?.id).toBe(SHEET);
    expect(result.openSession).toBeNull();
    expect(result.entitlements).toEqual({ POSTURE_ASSESSMENT: true, SKINFOLD_ASSESSMENT: false });
    expect(tx.trainingSession.findFirst).toHaveBeenCalledTimes(2);
    expect(tx.trainingSession.findMany).toHaveBeenCalledTimes(1);
  });
});

describe('TrainingLogsService.startFromTrainer (S8)', () => {
  const clientRow = { id: CLIENT, tenantId: TENANT, trainerId: TRAINER, deletedAt: null };
  const input = {
    id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f30',
    sheetId: SHEET,
    workoutId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f31',
    startedAt: NOW.toISOString(),
    sets: [],
  };

  it('uses the write policy: tenant-wide read without client:write cannot record a session', async () => {
    const reader: UserPrincipal = {
      kind: 'user',
      userId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f09',
      tenantId: TENANT,
      roleIds: [],
      roleKeys: ['AUDITOR'],
      permissions: new Set(['client:read:tenant', 'training-log:write']),
      isPlatform: false,
    };
    const findSession = vi.fn();
    const db = {
      tenantId: TENANT,
      client: { findUnique: vi.fn(async () => clientRow) },
      trainingSession: { findUnique: findSession },
    } as unknown as TenantPrisma;

    await expect(service(db).startFromTrainer(reader, CLIENT, input)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(findSession).not.toHaveBeenCalled();
  });
});
