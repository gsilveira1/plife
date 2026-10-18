import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPDB_COMMIT } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { REPDB_LICENSE_SHA256, RepdbLicenseError, verifyRepdbLicense } from './repdb-license';
import { RepdbFetchError } from './repdb-snapshot';

const COPY = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  '..',
  'prisma',
  'seeds',
  'licenses',
  'repdb-free-v1.0.md',
);
const LICENSE = readFileSync(COPY);

describe('verifyRepdbLicense (section 15.2.1, step 1)', () => {
  it('the license copy of the repository has the accepted hash', () => {
    expect(createHash('sha256').update(LICENSE).digest('hex')).toBe(REPDB_LICENSE_SHA256);
    expect(LICENSE.toString('utf8')).toContain('Free Tier License (v1.0)');
  });

  it('accepts the accepted text', async () => {
    await expect(verifyRepdbLicense({ read: async () => LICENSE })).resolves.toEqual({
      commit: REPDB_COMMIT,
      sha256: REPDB_LICENSE_SHA256,
    });
  });

  it('refuses a changed text', async () => {
    const changed = Buffer.concat([LICENSE, Buffer.from('\n8. New term.\n')]);
    await expect(verifyRepdbLicense({ read: async () => changed })).rejects.toThrow(
      RepdbLicenseError,
    );
  });

  it('refuses a missing license file', async () => {
    const read = async (): Promise<Buffer> => {
      throw new RepdbFetchError('LICENSE-DATA.md', 404, 'Download failed: HTTP 404');
    };
    await expect(verifyRepdbLicense({ read })).rejects.toThrow(/not available/);
  });
});
