import { SYSTEM_ROLES } from '@personallife/authz';
import { DEFAULT_PLAN_LIMITS, DEFAULT_PLAN_PRICES, PlatformConfig } from '@personallife/contracts';
import argon2 from 'argon2';
import type { PrismaClient } from '../../generated/client/client';
import {
  PLATFORM_TEMPLATE,
  PLATFORM_TEMPLATE_NAME,
  PLATFORM_TEMPLATE_VERSION,
} from './anamnesis-template';
import type { SeedLogger } from './db';

export const DEFAULT_TERMS_VERSION = '2026-10';

export interface PlatformSeedOptions {
  adminEmail?: string;
  adminPassword?: string;
  /** When true, a missing admin e-mail or password stops the seed (production and development). */
  requireAdmin: boolean;
  termsVersion?: string;
}

export function hashSecret(plain: string): Promise<string> {
  return argon2.hash(plain, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

/** System roles with their permissions (idempotent). */
export async function seedRoles(
  prisma: PrismaClient,
  logger: SeedLogger,
): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for (const role of Object.values(SYSTEM_ROLES)) {
    const existing = await prisma.role.findFirst({ where: { tenantId: null, key: role.key } });
    const row = existing
      ? await prisma.role.update({
          where: { id: existing.id },
          data: { scope: role.scope, system: true, description: role.description },
        })
      : await prisma.role.create({
          data: {
            key: role.key,
            scope: role.scope,
            tenantId: null,
            system: true,
            description: role.description,
          },
        });
    ids[role.key] = row.id;
    await prisma.rolePermission.deleteMany({
      where: { roleId: row.id, permission: { notIn: [...role.permissions] } },
    });
    await prisma.rolePermission.createMany({
      data: role.permissions.map((permission) => ({ roleId: row.id, permission })),
      skipDuplicates: true,
    });
  }
  logger.info('seed: system roles ready', { roles: Object.keys(ids) });
  return ids;
}

export async function seedPlatformConfig(
  prisma: PrismaClient,
  logger: SeedLogger,
  termsVersion: string,
): Promise<void> {
  const existing = await prisma.platformConfig.findUnique({ where: { key: 'default' } });
  const current = existing ? PlatformConfig.safeParse(existing.value) : null;
  const value: PlatformConfig = current?.success
    ? current.data
    : {
        planLimits: { ...DEFAULT_PLAN_LIMITS },
        termsVersion,
        planPrices: { ...DEFAULT_PLAN_PRICES },
      };
  await prisma.platformConfig.upsert({
    where: { key: 'default' },
    create: { key: 'default', value },
    update: existing && current?.success ? {} : { value },
  });
  logger.info('seed: platform config ready', { created: !existing });
}

export async function seedAnamnesisTemplate(
  prisma: PrismaClient,
  logger: SeedLogger,
): Promise<void> {
  const existing = await prisma.anamnesisTemplate.findFirst({
    where: { tenantId: null, name: PLATFORM_TEMPLATE_NAME, version: PLATFORM_TEMPLATE_VERSION },
  });
  if (existing) {
    await prisma.anamnesisTemplate.update({
      where: { id: existing.id },
      data: { schema: PLATFORM_TEMPLATE },
    });
  } else {
    await prisma.anamnesisTemplate.create({
      data: {
        tenantId: null,
        name: PLATFORM_TEMPLATE_NAME,
        version: PLATFORM_TEMPLATE_VERSION,
        schema: PLATFORM_TEMPLATE,
      },
    });
  }
  logger.info('seed: platform anamnesis template ready', {
    sections: PLATFORM_TEMPLATE.sections.length,
  });
}

export async function seedPlatformAdmin(
  prisma: PrismaClient,
  logger: SeedLogger,
  roleIds: Record<string, string>,
  options: PlatformSeedOptions,
): Promise<void> {
  const email = options.adminEmail?.trim().toLowerCase();
  const password = options.adminPassword;
  if (!email || !password) {
    if (options.requireAdmin)
      throw new Error(
        'SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required. Export them, or set them in apps/api/.env (see apps/api/.env.example).',
      );
    logger.warn('seed: platform admin skipped (SEED_ADMIN_EMAIL or SEED_ADMIN_PASSWORD not set)');
    return;
  }
  if (password.length < 10) throw new Error('SEED_ADMIN_PASSWORD must have at least 10 characters');
  const roleId = roleIds['PLATFORM_ADMIN'];
  if (!roleId) throw new Error('PLATFORM_ADMIN role is missing');
  const existing = await prisma.user.findUnique({ where: { email } });
  const user =
    existing ??
    (await prisma.user.create({
      data: { email, name: 'Platform admin', passwordHash: await hashSecret(password) },
    }));
  const membership = await prisma.membership.findFirst({
    where: { userId: user.id, tenantId: null, roleId },
  });
  if (!membership)
    await prisma.membership.create({ data: { userId: user.id, tenantId: null, roleId } });
  logger.info('seed: platform admin ready', { created: !existing });
}

/** Everything the API needs at start: roles, config, template, and the first admin. */
export async function seedPlatform(
  prisma: PrismaClient,
  logger: SeedLogger,
  options: PlatformSeedOptions,
): Promise<Record<string, string>> {
  const roleIds = await seedRoles(prisma, logger);
  await seedPlatformConfig(prisma, logger, options.termsVersion ?? DEFAULT_TERMS_VERSION);
  await seedAnamnesisTemplate(prisma, logger);
  await seedPlatformAdmin(prisma, logger, roleIds, options);
  return roleIds;
}
