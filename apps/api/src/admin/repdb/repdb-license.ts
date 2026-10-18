import { createHash } from 'node:crypto';
import { REPDB_COMMIT, REPDB_LICENSE_FILE } from '@personallife/contracts';
import type { RepdbSnapshot } from './repdb-snapshot';

/**
 * SHA-256 of `LICENSE-DATA.md` of the pinned commit ("RepDB Free Tier License v1.0"). The repository keeps
 * the same bytes in `prisma/seeds/licenses/repdb-free-v1.0.md`. When RepDB changes the terms, the hash
 * changes and the image import stops (section 15.2.1, step 1) until a person reads the new terms.
 */
export const REPDB_LICENSE_SHA256 =
  'aefa9845c43a82630047e1b69c1929b885e09308be557d0d04047432dd6f6edb';

/** The license file is missing, or its text is not the text that we accepted. */
export class RepdbLicenseError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'RepdbLicenseError';
  }
}

export interface LicenseCheck {
  commit: string;
  sha256: string;
}

export async function verifyRepdbLicense(
  snapshot: Pick<RepdbSnapshot, 'read'>,
  expectedSha256: string = REPDB_LICENSE_SHA256,
): Promise<LicenseCheck> {
  let text: Buffer;
  try {
    text = await snapshot.read(REPDB_LICENSE_FILE);
  } catch (error) {
    throw new RepdbLicenseError(`The RepDB license file is not available (${REPDB_LICENSE_FILE})`, {
      cause: error,
    });
  }
  const sha256 = createHash('sha256').update(text).digest('hex');
  if (sha256 !== expectedSha256) {
    throw new RepdbLicenseError(
      `The RepDB license changed: SHA-256 ${sha256}, expected ${expectedSha256}. Read the new terms first.`,
    );
  }
  return { commit: REPDB_COMMIT, sha256 };
}
