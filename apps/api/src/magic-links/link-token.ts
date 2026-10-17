import { randomToken, sha256Hex } from '../crypto/crypto.service';

/** URL token of a magic link: 32 random bytes as base64url. The database keeps only the SHA-256 (section 7.5). */
export function newLinkToken(): { token: string; tokenHash: string } {
  const token = randomToken(32);
  return { token, tokenHash: sha256Hex(token) };
}

export function hashLinkToken(token: string): string {
  return sha256Hex(token);
}

export function linkUrl(publicWebUrl: string, token: string): string {
  return `${publicWebUrl.replace(/\/$/, '')}/l/${token}`;
}
