#!/usr/bin/env node
// Runs a command only when the given environment variables are set.
// Usage: node bin/require-env.mjs VAR1 [VAR2 ...] -- <command> [args]
// When a variable is missing, the script prints the reason and exits with 0, so that
// `pnpm test` at the root of the monorepo does not fail on a machine without an API.
// CI sets the variables before it runs the suite (see .github/workflows/ci.yml).
import { spawnSync } from 'node:child_process';

const separator = process.argv.indexOf('--');
if (separator === -1 || separator === process.argv.length - 1) {
  console.error('require-env: usage: require-env.mjs VAR [VAR ...] -- <command> [args]');
  process.exit(2);
}

const variables = process.argv.slice(2, separator);
const command = process.argv.slice(separator + 1);
const missing = variables.filter((name) => !process.env[name]);

if (missing.length > 0) {
  console.warn(
    `require-env: SKIPPED "${command.join(' ')}" because ${missing.join(', ')} is not set. ` +
      'Set the variable to run this suite.',
  );
  process.exit(0);
}

const result = spawnSync(command[0], command.slice(1), { stdio: 'inherit', env: process.env });
if (result.error) {
  console.error(`require-env: could not start "${command[0]}": ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
