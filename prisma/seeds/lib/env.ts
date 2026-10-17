import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

/** Local environment file of the API. The seeds read the same file as the API process. */
export const API_ENV_FILE = path.resolve(__dirname, '..', '..', '..', 'apps', 'api', '.env');

/**
 * Loads a local `.env` file for development (12-factor: the environment is the source, the file is only
 * a convenience). The values that the shell exports win. Does nothing in production or when the file
 * does not exist. Returns true when it loaded the file.
 * The API has a copy in `apps/api/src/env.ts`: this tooling package must not import the API.
 */
export function loadLocalEnv(file = API_ENV_FILE, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env['NODE_ENV'] === 'production' || !existsSync(file)) return false;
  for (const [key, value] of Object.entries(parseEnv(readFileSync(file, 'utf8')))) {
    if (env[key] === undefined) env[key] = value;
  }
  return true;
}
