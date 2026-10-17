import '../load-env';
import 'reflect-metadata';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Writes `apps/api/openapi.json` without a database. The CI diffs this file to catch breaking changes.
 * Run: `pnpm --filter @personallife/api openapi` (it builds first: Nest DI needs the decorator metadata
 * that `tsc` emits, and `tsx` does not emit it).
 */
async function main(): Promise<void> {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: process.env['DATABASE_URL'] ?? 'postgresql://unused:unused@127.0.0.1:1/unused',
    JWT_PRIVATE_KEY: privateKey,
    JWT_PUBLIC_KEY: publicKey,
    PUBLIC_WEB_URL: 'http://localhost:4321',
    ENCRYPTION_MASTER_KEY: randomBytes(32).toString('base64'),
    LOG_LEVEL: 'silent',
  });
  const { createApp, buildOpenApi } = await import('../bootstrap.js');
  const { app } = await createApp();
  await app.init();
  const document = buildOpenApi(app);
  const target = path.join(__dirname, '..', '..', 'openapi.json');
  writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`);
  await app.close();
  process.stdout.write(`OpenAPI written to ${target}\n`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
