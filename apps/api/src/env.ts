import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

/** `apps/api/.env`, from `src` (tsx) and from `dist` (node). */
export const API_ENV_FILE = path.resolve(__dirname, '..', '.env');

/**
 * Loads a local `.env` file for development (12-factor: the environment is the source, the file is only
 * a convenience). The values that the shell exports win. Does nothing in production or when the file
 * does not exist. Returns true when it loaded the file.
 * The seeds have a copy in `prisma/seeds/lib/env.ts`: that tooling package must not import the API.
 */
export function loadLocalEnv(file = API_ENV_FILE, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env['NODE_ENV'] === 'production' || !existsSync(file)) return false;
  for (const [key, value] of Object.entries(parseEnv(readFileSync(file, 'utf8')))) {
    if (env[key] === undefined) env[key] = value;
  }
  return true;
}
