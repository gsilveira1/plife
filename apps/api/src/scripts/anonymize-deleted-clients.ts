/**
 * LGPD retention (section 9). Since wave 3 the job runner does this work: the schedule
 * `JOBS_CRON_CLIENTS_ANONYMIZE` sends the job `clients.anonymize`, which sends one child job for each tenant.
 * Each child anonymizes the clients that were soft deleted more than `CLIENT_RETENTION_DAYS` days ago
 * (default 30). This script only sends the primary job by hand, with the same lock and the same
 * deduplication as the schedule. A running API worker (`JOBS_ENABLED=true`) does the work.
 *
 *   pnpm --filter @personallife/api build && node apps/api/dist/scripts/anonymize-deleted-clients.js [window]
 *
 * It uses `DATABASE_URL`. It prints the job id as JSON, or `null` when the job is already queued or active.
 * Exit code 1 on an error.
 */
import '../load-env';
async function main(): Promise<void> {
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is not set');
  const window = process.argv[2];
  const { enqueuePrimaryJob } = await import('../jobs/enqueue.js');
  const jobId = await enqueuePrimaryJob(url, 'clients.anonymize', window);
  process.stdout.write(
    `${JSON.stringify({ type: 'clients.anonymize', window: window ?? null, jobId })}\n`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
