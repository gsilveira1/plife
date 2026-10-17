import 'reflect-metadata';

/**
 * LGPD retention job (section 9): anonymizes every client that was soft deleted more than
 * `CLIENT_RETENTION_DAYS` days ago (default 30). It replaces the name, phone, birth date, sex, goal, and PIN
 * with placeholders and writes an audit row `client.anonymize` for each client. It is idempotent: a client is
 * anonymized once (`anonymizedAt`).
 *
 * Run from the built image with the API environment (`DATABASE_URL`, JWT keys, master key):
 *   pnpm --filter @personallife/api build && node apps/api/dist/scripts/anonymize-deleted-clients.js
 * Schedule it daily (for example a Fly.io scheduled machine or a cron in the API container).
 * Exit code 1 when one client could not be anonymized; the counts are printed as JSON on stdout.
 */
async function main(): Promise<void> {
  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../app.module.js');
  const { ClientsService, DEFAULT_RETENTION_DAYS } = await import('../clients/clients.service.js');
  const raw = process.env['CLIENT_RETENTION_DAYS'];
  const retentionDays = raw ? Number(raw) : DEFAULT_RETENTION_DAYS;
  if (!Number.isInteger(retentionDays) || retentionDays < 0) {
    throw new Error(`CLIENT_RETENTION_DAYS must be a non-negative integer, got "${raw}"`);
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const result = await app.get(ClientsService).anonymizeDeletedClients(retentionDays);
    process.stdout.write(`${JSON.stringify({ retentionDays, ...result })}\n`);
    if (result.failed > 0) process.exitCode = 1;
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
