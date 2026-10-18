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
  /**
   * The download cache. Default (R-S7): `personallife/repdb/<commit>` in the cache directory of the user
   * (`XDG_CACHE_HOME`, else `~/.cache`), never the shared temporary directory. The snapshot keeps it at
   * mode 0700 and checks each cached file against a SHA-256 manifest.
   */
  REPDB_CACHE_DIR: z.string().min(1).optional(),
  XDG_CACHE_HOME: z.string().min(1).optional(),
  /** Exercises processed at the same time. */
  REPDB_IMPORT_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
  /** `false`: send no `media.process` job; the worker sweep processes the PENDING items. */
  REPDB_MEDIA_ENQUEUE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

export interface RepdbMediaEnv {
  REPDB_SOURCE_DIR?: string | undefined;
  REPDB_CACHE_DIR: string;
  REPDB_IMPORT_CONCURRENCY: number;
  REPDB_MEDIA_ENQUEUE: boolean;
}

/** R-S7: the default cache directory of the RepDB snapshot, in the cache directory of the user. */
export function defaultRepdbCacheDir(xdgCacheHome: string | undefined): string {
  const base =
    xdgCacheHome && path.isAbsolute(xdgCacheHome)
      ? xdgCacheHome
      : path.join(os.homedir(), '.cache');
  return path.join(base, 'personallife', 'repdb', REPDB_COMMIT);
}

export function parseRepdbMediaEnv(env: NodeJS.ProcessEnv = process.env): RepdbMediaEnv {
  const values = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const result = RepdbMediaEnvSchema.safeParse(values);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid RepDB import configuration: ${problems}`);
  }
  const { XDG_CACHE_HOME, REPDB_CACHE_DIR, REPDB_SOURCE_DIR, ...rest } = result.data;
  return {
    ...(REPDB_SOURCE_DIR === undefined ? {} : { REPDB_SOURCE_DIR }),
    ...rest,
    REPDB_CACHE_DIR: REPDB_CACHE_DIR ?? defaultRepdbCacheDir(XDG_CACHE_HOME),
  };
}
