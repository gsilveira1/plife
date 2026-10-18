import { ADMIN_JOB_PAYLOAD_MAX_BYTES, ADMIN_JOB_REDACTED_KEY } from '@personallife/contracts';

/** The value that replaces a secret or a personal value in a job payload (RN48). */
export const REDACTED_VALUE = '[REDACTED]';

/** The value that replaces a part of a payload that is deeper than `MAX_PAYLOAD_DEPTH`. */
export const DEPTH_LIMIT_VALUE = '[DEPTH LIMIT]';

/** The maximum depth that the redaction walks. A deeper value is replaced and the payload is truncated. */
export const MAX_PAYLOAD_DEPTH = 32;

export interface SafePayload {
  value: unknown;
  redacted: boolean;
  truncated: boolean;
}

interface WalkState {
  redacted: boolean;
  truncated: boolean;
}

function walk(value: unknown, depth: number, state: WalkState): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_PAYLOAD_DEPTH) {
    state.truncated = true;
    return DEPTH_LIMIT_VALUE;
  }
  if (Array.isArray(value)) return value.map((item) => walk(item, depth + 1, state));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (ADMIN_JOB_REDACTED_KEY.test(key)) {
      out[key] = REDACTED_VALUE;
      state.redacted = true;
    } else {
      out[key] = walk(item, depth + 1, state);
    }
  }
  return out;
}

/**
 * Removes the secrets from a job payload: the value of each key that matches `ADMIN_JOB_REDACTED_KEY`
 * becomes `"[REDACTED]"`, at all depths (objects in arrays too). The input does not change.
 */
export function redactPayload(value: unknown): SafePayload {
  const state: WalkState = { redacted: false, truncated: false };
  const out = walk(value, 0, state);
  return { value: out, ...state };
}

/**
 * Cuts `text` to at most `maxBytes` bytes of UTF-8. The cut never splits a character, so the result is
 * valid text.
 */
export function cutUtf8(text: string, maxBytes: number): string {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length <= maxBytes) return text;
  let end = maxBytes;
  // A UTF-8 continuation byte has the bits 10xxxxxx. Move back to the start of a character.
  while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) end -= 1;
  return bytes.subarray(0, end).toString('utf8');
}

/**
 * The payload that the jobs panel shows (`data` or `output` of a job). First the redaction, then the size
 * limit: when the JSON text of the redacted value is larger than `ADMIN_JOB_PAYLOAD_MAX_BYTES`, the value
 * becomes the first bytes of that JSON text (a string) and `truncated` is true. Thus a cut never shows a
 * value that the redaction removed.
 */
export function safePayload(
  value: unknown,
  maxBytes: number = ADMIN_JOB_PAYLOAD_MAX_BYTES,
): SafePayload {
  const redacted = redactPayload(value);
  if (redacted.value === null || redacted.value === undefined) {
    return { value: null, redacted: redacted.redacted, truncated: redacted.truncated };
  }
  const text = JSON.stringify(redacted.value);
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return redacted;
  return { value: cutUtf8(text, maxBytes), redacted: redacted.redacted, truncated: true };
}
