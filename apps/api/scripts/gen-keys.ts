import { generateKeyPairSync } from 'node:crypto';
import { randomBytes } from 'node:crypto';

/**
 * Prints development secrets: an RS256 key pair (PEM, one line with `\n`) and a master key.
 * Usage: `pnpm gen:keys >> .env`
 */
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const oneLine = (pem: string): string => pem.trim().replace(/\n/g, '\\n');
process.stdout.write(`JWT_PRIVATE_KEY="${oneLine(privateKey)}"\n`);
process.stdout.write(`JWT_PUBLIC_KEY="${oneLine(publicKey)}"\n`);
process.stdout.write(`ENCRYPTION_MASTER_KEY="${randomBytes(32).toString('base64')}"\n`);
