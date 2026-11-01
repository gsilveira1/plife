import { createHmac, timingSafeEqual } from 'node:crypto';
import { BOTCENTER_TOLERANCE_SECONDS } from '@personallife/contracts';

export const BOTCENTER_SIGNATURE_VERSION = 'v1';

const HEX_SHA256 = /^[0-9a-f]{64}$/;
const TIMESTAMP_DIGITS = /^\d{1,15}$/;

export type BotCenterVerificationFailureReason =
  | 'missing_secret'
  | 'missing_header'
  | 'invalid_timestamp'
  | 'timestamp_out_of_tolerance'
  | 'malformed_signature'
  | 'signature_mismatch';

export type BotCenterWebhookVerificationResult =
  | { valid: true }
  | { valid: false; reason: BotCenterVerificationFailureReason };

export interface VerifyBotCenterWebhookInput {
  rawBody: string | Buffer | undefined;
  signatureHeader: string | undefined;
  timestampHeader: string | undefined;
  secret: string | undefined;
  nowSeconds?: number;
  toleranceSeconds?: number;
}

function computeHmacDigest(
  secret: string,
  timestampSeconds: number,
  rawBody: string | Buffer,
): Buffer {
  const bodyBuf = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;
  return createHmac('sha256', secret)
    .update(`${timestampSeconds}.`, 'utf8')
    .update(bodyBuf)
    .digest();
}

/**
 * Signs a raw webhook payload using the BotCenter `v1=<hex>` HMAC-SHA256 format over `<timestamp>.<rawBody>`.
 */
export function signBotCenterWebhook(
  secret: string,
  timestampSeconds: number,
  rawBody: string | Buffer,
): string {
  if (!secret) {
    throw new TypeError('secret must not be empty');
  }
  if (!Number.isSafeInteger(timestampSeconds) || timestampSeconds < 0) {
    throw new TypeError(`timestampSeconds must be a non-negative integer, got ${timestampSeconds}`);
  }
  return `${BOTCENTER_SIGNATURE_VERSION}=${computeHmacDigest(secret, timestampSeconds, rawBody).toString('hex')}`;
}

/**
 * Verifies a BotCenter webhook signature with a timing-safe comparison and returns the detailed failure reason.
 * Supports multiple `v1=<hex>` values separated by spaces or commas during the 24h secret rotation grace window.
 */
export function verifyBotCenterWebhookDetailed(
  input: VerifyBotCenterWebhookInput,
): BotCenterWebhookVerificationResult {
  const { rawBody, signatureHeader, timestampHeader, secret } = input;
  if (!secret || secret.trim().length === 0) {
    return { valid: false, reason: 'missing_secret' };
  }
  if (
    rawBody === undefined ||
    !signatureHeader ||
    signatureHeader.trim().length === 0 ||
    !timestampHeader ||
    timestampHeader.trim().length === 0
  ) {
    return { valid: false, reason: 'missing_header' };
  }
  if (!TIMESTAMP_DIGITS.test(timestampHeader)) {
    return { valid: false, reason: 'invalid_timestamp' };
  }

  const timestampSeconds = Number(timestampHeader);
  const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const toleranceSeconds = input.toleranceSeconds ?? BOTCENTER_TOLERANCE_SECONDS;
  if (Math.abs(nowSeconds - timestampSeconds) > toleranceSeconds) {
    return { valid: false, reason: 'timestamp_out_of_tolerance' };
  }

  const prefix = `${BOTCENTER_SIGNATURE_VERSION}=`;
  const candidates = signatureHeader
    .split(/[\s,]+/)
    .filter((part) => part.startsWith(prefix))
    .map((part) => part.slice(prefix.length))
    .filter((hex) => HEX_SHA256.test(hex));

  if (candidates.length === 0) {
    return { valid: false, reason: 'malformed_signature' };
  }

  const expected = computeHmacDigest(secret, timestampSeconds, rawBody);
  const matched = candidates.some((hex) => {
    const candidateBuf = Buffer.from(hex, 'hex');
    return candidateBuf.length === expected.length && timingSafeEqual(candidateBuf, expected);
  });

  return matched ? { valid: true } : { valid: false, reason: 'signature_mismatch' };
}

/**
 * Verifies a BotCenter HMAC-SHA256 webhook signature over `<timestamp>.<rawBody>`.
 * Enforces a 5-minute (300s) anti-replay window and supports multiple `v1=...` signatures during secret rotation.
 */
export function verifyBotCenterWebhook(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  timestampHeader: string | undefined,
  secret: string,
  nowSeconds?: number,
  toleranceSeconds = BOTCENTER_TOLERANCE_SECONDS,
): boolean {
  return verifyBotCenterWebhookDetailed({
    rawBody,
    signatureHeader,
    timestampHeader,
    secret,
    nowSeconds,
    toleranceSeconds,
  }).valid;
}
