/**
 * Deploy step of the job runner: installs or migrates the pg-boss objects in the schema `pgboss` and grants
 * them to `personallife_app`. Run it with the migration role, after `prisma migrate deploy`:
 *   pnpm --filter @personallife/api db:release        (both steps; the release command of Fly)
 *   pnpm --filter @personallife/api db:jobs:install   (this step only, from `dist`)
 * It prints the schema and the pg-boss schema version as JSON. Exit code 1 on an error.
 */
import '../load-env';
async function main(): Promise<void> {
  const url = process.env['DATABASE_URL_MIGRATE'];
  if (!url) throw new Error('DATABASE_URL_MIGRATE is not set');
  const { installJobsSchema } = await import('../jobs/jobs-schema.js');
  const result = await installJobsSchema(url);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
