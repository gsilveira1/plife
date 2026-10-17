/**
 * Triggers a scheduled job by hand: it sends the primary job, and a running API worker does the work.
 *   node dist/scripts/run-job.js <type> [window]
 *   <type>    anamnesis.expire | clients.anonymize | idempotency.purge
 *   [window]  optional label ([A-Za-z0-9._-]). Without it, the current window applies, and the tenants that
 *             already ran in this window are skipped. Give a new label (for example `manual-1`) to run again.
 * It uses `DATABASE_URL` (the API role). It prints the job id as JSON, or `null` when a primary job of this
 * type is already queued or active.
 */
import '../load-env';
async function main(): Promise<void> {
  const [type, window] = process.argv.slice(2);
  const { isJobType, JOB_TYPES } = await import('../jobs/job-definitions.js');
  if (!type || !isJobType(type)) {
    throw new Error(`Usage: run-job <type> [window]. Types: ${JOB_TYPES.join(', ')}`);
  }
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is not set');
  const { enqueuePrimaryJob } = await import('../jobs/enqueue.js');
  const jobId = await enqueuePrimaryJob(url, type, window);
  process.stdout.write(`${JSON.stringify({ type, window: window ?? null, jobId })}\n`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
