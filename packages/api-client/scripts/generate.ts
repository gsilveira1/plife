/**
 * Compare `openapi.json` of the API with the routes of `src/endpoints.ts`.
 * Usage (after `pnpm build`): `node scripts/generate.ts path/to/openapi.json`
 * Exit code 1 when a route is missing on either side. CI runs it after the API exports its document.
 */
import { readFile } from 'node:fs/promises';
import { createApi, ENDPOINT_CATALOGUE, formatReport, reportEndpoints } from '../dist/index.js';

const file = process.argv[2];
if (file === undefined) {
  console.error('usage: node scripts/generate.ts <openapi.json>');
  process.exit(2);
}

// Instantiate the API once, so the catalogue is complete.
createApi({ request: () => Promise.reject(new Error('not callable in the report')) });

const doc: unknown = JSON.parse(await readFile(file, 'utf8'));
if (typeof doc !== 'object' || doc === null) {
  console.error(`${file}: not an OpenAPI document`);
  process.exit(2);
}
const report = reportEndpoints(doc, ENDPOINT_CATALOGUE);
process.stdout.write(`${formatReport(report)}\n`);
process.exit(report.missingInClient.length + report.missingInApi.length > 0 ? 1 : 0);
