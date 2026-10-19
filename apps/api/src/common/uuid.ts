/**
 * The text form of a UUID (any version), without case. The one copy of the pattern (finding P2-A9): the
 * keyset cursors, the entitlement guard, the job payloads, and the jobs panel use it.
 */
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when `value` is a string in the text form of a UUID. */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}
