import os from 'node:os';
import path from 'node:path';
import { REPDB_COMMIT } from '@personallife/contracts';
import { z } from 'zod';

/**
 * The variables of the RepDB image import (`media:import-repdb`). The script also reads the API
 * configuration (`loadConfig`) for the database, the storage, and the job queue.
 */
const RepdbMediaEnvSchema = z.object({
  /** A local directory with the layout of the pinned commit (tests and offline runs). No download. */
  REPDB_SOURCE_DIR: z.string().min(1).optional(),
  /** The download cache. Default: a temporary directory (the cache is not persistent data). */
  REPDB_CACHE_DIR: z
    .string()
    .min(1)
    .default(path.join(os.tmpdir(), 'personallife-repdb', REPDB_COMMIT)),
  /** Exercises processed at the same time. */
  REPDB_IMPORT_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
  /** `false`: send no `media.process` job; the worker sweep processes the PENDING items. */
  REPDB_MEDIA_ENQUEUE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

export type RepdbMediaEnv = z.infer<typeof RepdbMediaEnvSchema>;

export function parseRepdbMediaEnv(env: NodeJS.ProcessEnv = process.env): RepdbMediaEnv {
  const values = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const result = RepdbMediaEnvSchema.safeParse(values);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid RepDB import configuration: ${problems}`);
  }
  return result.data;
}
