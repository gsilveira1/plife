import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import path from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { Pool } from 'pg';
import type { TestProject } from 'vitest/node';

export interface PgTestContext {
  host: string;
  port: number;
  ownerUser: string;
  password: string;
  maintenanceDb: string;
  templateDb: string;
  appUser: string;
  adminUser: string;
  jwtPrivateKey: string;
  jwtPublicKey: string;
  masterKey: string;
  adminEmail: string;
  adminPassword: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    pgTest: PgTestContext;
  }
}

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const SAMPLE_EXERCISES = path.join(REPO_ROOT, 'prisma', 'seeds', 'exercises.sample.json');
const TEMPLATE_DB = 'pl_template';

/**
 * One PostgreSQL 16 container for the whole run (random host port, never fixed). The template database gets
 * the migrations (as the owner) and the platform seed. Each test file clones it (see `harness.ts`).
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const container = await new PostgreSqlContainer('postgres:16-alpine')
    .withDatabase('postgres')
    .withUsername('postgres')
    .withPassword('test')
    .start();
  const host = container.getHost();
  const port = container.getMappedPort(5432);
  const password = 'test';
  const maintenance = new Pool({ connectionString: container.getConnectionUri() });
  await maintenance.query(`CREATE DATABASE "${TEMPLATE_DB}"`);
  const templateUrl = `postgresql://postgres:${password}@${host}:${port}/${TEMPLATE_DB}`;

  const run = (args: string[], extraEnv: Record<string, string>): void => {
    execFileSync('pnpm', args, {
      cwd: REPO_ROOT,
      env: { ...process.env, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  };
  const adminEmail = 'admin@test.local';
  const adminPassword = 'AdminPassword123!';
  run(['--filter', '@personallife/prisma', 'generate'], {});
  run(['--filter', '@personallife/prisma', 'migrate'], { DATABASE_URL_MIGRATE: templateUrl });
  run(['--filter', '@personallife/prisma', 'seed'], {
    DATABASE_URL_MIGRATE: templateUrl,
    NODE_ENV: 'test',
    SEED_ADMIN_EMAIL: adminEmail,
    SEED_ADMIN_PASSWORD: adminPassword,
    SEED_EXERCISES_FILE: SAMPLE_EXERCISES,
  });
  await maintenance.query(
    `CREATE ROLE pl_app LOGIN PASSWORD '${password}' IN ROLE personallife_app`,
  );
  await maintenance.query(
    // BYPASSRLS is a role attribute and is not inherited through membership (wave 2, admin-console).
    `CREATE ROLE pl_admin LOGIN BYPASSRLS PASSWORD '${password}' IN ROLE personallife_admin`,
  );

  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  project.provide('pgTest', {
    host,
    port,
    ownerUser: 'postgres',
    password,
    maintenanceDb: 'postgres',
    templateDb: TEMPLATE_DB,
    appUser: 'pl_app',
    adminUser: 'pl_admin',
    jwtPrivateKey: privateKey,
    jwtPublicKey: publicKey,
    masterKey: randomBytes(32).toString('base64'),
    adminEmail,
    adminPassword,
  });

  return async () => {
    await maintenance.end();
    await container.stop();
  };
}
