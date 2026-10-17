import './lib/load-env';
import { createCipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { consoleLogger, createSeedClient } from './lib/db';
import { hashSecret, seedRoles } from './lib/platform';

/**
 * Development data: one tenant, one trainer (TENANT_OWNER + TRAINER), three clients (one for each modality)
 * with PIN 123456 and a CLIENT link each. Never runs in production.
 * Trainer login: trainer@personallife.local / Trainer123456!
 * Admin login: admin@personallife.local / Admin123456!! with the TOTP secret `DEV_ADMIN_TOTP_SECRET`.
 */
export const DEV_TENANT_ID = '00000000-0000-4000-8000-000000000001';
export const DEV_TRAINER_ID = '00000000-0000-4000-8000-000000000002';
export const DEV_TRAINER_EMAIL = 'trainer@personallife.local';
export const DEV_TRAINER_PASSWORD = 'Trainer123456!';
export const DEV_PIN = '123456';
/**
 * Platform admin with MFA enabled for the admin console (RN05). The TOTP secret is fixed so that the
 * BDD and E2E suites can log in. The seed needs `ENCRYPTION_MASTER_KEY` (the same value as the API) to
 * store the secret; without it the admin is created without MFA and the first login runs the setup.
 */
export const DEV_ADMIN_ID = '00000000-0000-4000-8000-000000000003';
export const DEV_ADMIN_EMAIL = 'admin@personallife.local';
export const DEV_ADMIN_PASSWORD = 'Admin123456!!';
export const DEV_ADMIN_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

/** Same layout as `CryptoService.encryptWithMasterKey`: iv (12) + tag (16) + ciphertext, AAD `mfa:<userId>`. */
function encryptMfaSecret(
  masterKeyBase64: string,
  userId: string,
  secret: string,
): Uint8Array<ArrayBuffer> {
  const key = Buffer.from(masterKeyBase64, 'base64');
  if (key.length !== 32) throw new Error('ENCRYPTION_MASTER_KEY must be the base64 of 32 bytes');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`mfa:${userId}`, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(secret, 'utf8')), cipher.final()]);
  return new Uint8Array(Buffer.concat([iv, cipher.getAuthTag(), ciphertext]));
}
const DEV_CLIENTS = [
  {
    id: '00000000-0000-4000-8000-000000000011',
    name: 'Ana Presencial',
    modality: 'PRESENCIAL' as const,
    sex: 'FEMALE' as const,
  },
  {
    id: '00000000-0000-4000-8000-000000000012',
    name: 'Bruno Consultoria',
    modality: 'CONSULTORIA' as const,
    sex: 'MALE' as const,
  },
  {
    id: '00000000-0000-4000-8000-000000000013',
    name: 'Carla Híbrida',
    modality: 'HIBRIDO' as const,
    sex: 'FEMALE' as const,
  },
];

async function main(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('seed-dev must not run in production');
  }
  const prisma = createSeedClient();
  const logger = consoleLogger;
  try {
    const roleIds = await seedRoles(prisma, logger);
    const passwordHash = await hashSecret(DEV_TRAINER_PASSWORD);
    const pinHash = await hashSecret(DEV_PIN);
    const publicWebUrl = process.env['PUBLIC_WEB_URL'] ?? 'http://localhost:4321';
    const links: string[] = [];

    await prisma.$transaction(async (tx) => {
      // The seed runs as the owner. The tenant context is still set, so the seed also works for a non-superuser owner.
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${DEV_TENANT_ID}, true)`;
      await tx.tenant.upsert({
        where: { id: DEV_TENANT_ID },
        create: { id: DEV_TENANT_ID, name: 'Studio Demo', plan: 'PRO' },
        update: {},
      });
      await tx.user.upsert({
        where: { id: DEV_TRAINER_ID },
        create: {
          id: DEV_TRAINER_ID,
          email: DEV_TRAINER_EMAIL,
          name: 'Treinador Demo',
          passwordHash,
        },
        update: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      });
      for (const key of ['TENANT_OWNER', 'TRAINER'] as const) {
        const roleId = roleIds[key]!;
        const existing = await tx.membership.findFirst({
          where: { userId: DEV_TRAINER_ID, tenantId: DEV_TENANT_ID, roleId },
        });
        if (!existing)
          await tx.membership.create({
            data: { userId: DEV_TRAINER_ID, tenantId: DEV_TENANT_ID, roleId },
          });
      }
      const dataKey = await tx.tenantDataKey.findUnique({ where: { tenantId: DEV_TENANT_ID } });
      if (!dataKey) {
        // The API wraps a real key with ENCRYPTION_MASTER_KEY at tenant creation. The dev seed leaves a placeholder; wave 2
        // re-wraps it on first use when the key is not decryptable.
        await tx.tenantDataKey.create({
          data: {
            tenantId: DEV_TENANT_ID,
            wrappedKey: new Uint8Array(randomBytes(60)),
            keyVersion: 0,
          },
        });
      }
      for (const client of DEV_CLIENTS) {
        await tx.client.upsert({
          where: { id: client.id },
          create: {
            id: client.id,
            tenantId: DEV_TENANT_ID,
            trainerId: DEV_TRAINER_ID,
            name: client.name,
            modality: client.modality,
            sex: client.sex,
            pinHash,
          },
          update: {
            pinHash,
            pinFailedAttempts: 0,
            pinLockedUntil: null,
            status: 'ACTIVE',
            deletedAt: null,
          },
        });
        await tx.clientModalityChange.deleteMany({ where: { clientId: client.id } });
        await tx.clientModalityChange.create({
          data: {
            tenantId: DEV_TENANT_ID,
            clientId: client.id,
            from: null,
            to: client.modality,
            changedBy: DEV_TRAINER_ID,
          },
        });
        for (const feature of ['POSTURE_ASSESSMENT', 'SKINFOLD_ASSESSMENT'] as const) {
          await tx.clientEntitlement.upsert({
            where: { clientId_feature: { clientId: client.id, feature } },
            create: {
              clientId: client.id,
              tenantId: DEV_TENANT_ID,
              feature,
              enabled: true,
              changedBy: DEV_TRAINER_ID,
            },
            update: { enabled: true },
          });
        }
        const token = randomBytes(32).toString('base64url');
        const tokenHash = createHash('sha256').update(token).digest('hex');
        await tx.magicLink.updateMany({
          where: { clientId: client.id, type: 'CLIENT', revokedAt: null },
          data: { revokedAt: new Date(), version: { increment: 1 } },
        });
        await tx.magicLink.create({
          data: {
            id: randomUUID(),
            tenantId: DEV_TENANT_ID,
            clientId: client.id,
            type: 'CLIENT',
            tokenHash,
            createdById: DEV_TRAINER_ID,
          },
        });
        links.push(`${publicWebUrl}/l/${token}`);
      }
    });

    // Platform admin (outside the tenant transaction: platform rows have no tenant).
    const masterKey = process.env['ENCRYPTION_MASTER_KEY'];
    const adminPasswordHash = await hashSecret(DEV_ADMIN_PASSWORD);
    const mfa = masterKey
      ? {
          mfaSecretCiphertext: encryptMfaSecret(masterKey, DEV_ADMIN_ID, DEV_ADMIN_TOTP_SECRET),
          mfaEnabled: true,
        }
      : {};
    if (!masterKey)
      logger.warn('seed-dev: ENCRYPTION_MASTER_KEY not set, the dev admin starts without MFA');
    await prisma.user.upsert({
      where: { id: DEV_ADMIN_ID },
      create: {
        id: DEV_ADMIN_ID,
        email: DEV_ADMIN_EMAIL,
        name: 'Admin Demo',
        passwordHash: adminPasswordHash,
        ...mfa,
      },
      update: {
        passwordHash: adminPasswordHash,
        failedLoginAttempts: 0,
        lockedUntil: null,
        ...mfa,
      },
    });
    const adminRoleId = roleIds['PLATFORM_ADMIN']!;
    const adminMembership = await prisma.membership.findFirst({
      where: { userId: DEV_ADMIN_ID, tenantId: null, roleId: adminRoleId },
    });
    if (!adminMembership)
      await prisma.membership.create({
        data: { userId: DEV_ADMIN_ID, tenantId: null, roleId: adminRoleId },
      });

    logger.info('seed-dev: done', {
      admin: DEV_ADMIN_EMAIL,
      adminMfa: Boolean(masterKey),
      tenantId: DEV_TENANT_ID,
      trainer: DEV_TRAINER_EMAIL,
      clients: DEV_CLIENTS.length,
    });
    // Development only: the plain links are printed once so that the developer can open the client page.
    for (const url of links) process.stdout.write(`client link (PIN ${DEV_PIN}): ${url}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
