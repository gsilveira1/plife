import '../src/load-env';
import { Client } from 'pg';
import { generate } from 'otplib';
import { decryptWithKey } from '../src/crypto/crypto.service';

const DEFAULT_DEV_ADMIN_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

async function resolveSecret(input?: string): Promise<{ secret: string; description: string }> {
  // If argument is explicitly provided and looks like a Base32 secret (16-32 uppercase alphanumeric chars without @)
  if (input && /^[A-Z2-7]{16,64}$/i.test(input) && !input.includes('@')) {
    return { secret: input.toUpperCase(), description: 'Direct Base32 Secret' };
  }

  const email = (input && input.includes('@') ? input : process.env['SEED_ADMIN_EMAIL'])
    ?.trim()
    .toLowerCase();
  const dbUrl = process.env['DATABASE_URL_MIGRATE'] ?? process.env['DATABASE_URL'];
  const masterKey = process.env['ENCRYPTION_MASTER_KEY'];

  if (email && dbUrl && masterKey) {
    const client = new Client({ connectionString: dbUrl });
    try {
      await client.connect();
      const res = await client.query<{
        id: string;
        email: string;
        mfa_ciphertext: Buffer | null;
        mfa_enabled: boolean;
      }>(
        'SELECT id, email, "mfaSecretCiphertext" as mfa_ciphertext, "mfaEnabled" as mfa_enabled FROM users WHERE LOWER(email) = $1 LIMIT 1',
        [email],
      );
      if (res.rows.length > 0 && res.rows[0]?.mfa_ciphertext) {
        const row = res.rows[0];
        const key = Buffer.from(masterKey, 'base64');
        const decrypted = decryptWithKey(
          key,
          Buffer.from(row.mfa_ciphertext!),
          `mfa:${row.id}`,
        ).toString('utf8');
        return { secret: decrypted, description: `User ${row.email} (from DB)` };
      }
    } catch {
      // Fallback if DB is not reachable
    } finally {
      await client.end().catch(() => {});
    }
  }

  return { secret: DEFAULT_DEV_ADMIN_SECRET, description: 'Default Dev Admin (seed-dev.ts)' };
}

async function main(): Promise<void> {
  const input = process.argv[2];
  const { secret, description } = await resolveSecret(input);
  const token = await generate({ secret });
  process.stdout.write(
    `\n🔑 MFA TOTP Token: \x1b[1m\x1b[32m${token}\x1b[0m\n   Origem: ${description}\n   Secret: ${secret}\n\n`,
  );
}

main().catch((err: unknown) => {
  process.stderr.write(`${String(err)}\n`);
  process.exit(1);
});
