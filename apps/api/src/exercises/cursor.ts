import { ValidationError } from '../common/errors/domain-error';

/**
 * Opaque cursor for the keyset pagination (section 7.4): a base64url JSON object with the sort keys
 * of the last row of the page. The shape is validated on decode so a bad cursor is a 400, not a 500.
 */
export function encodeCursor(value: Record<string, string>): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

export function decodeCursor<K extends string>(
  cursor: string,
  keys: readonly K[],
): Record<K, string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new ValidationError('Invalid cursor', [{ path: 'cursor', message: 'Malformed cursor' }]);
  }
  if (!parsed || typeof parsed !== 'object')
    throw new ValidationError('Invalid cursor', [{ path: 'cursor', message: 'Malformed cursor' }]);
  const record = parsed as Record<string, unknown>;
  const out = {} as Record<K, string>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value !== 'string')
      throw new ValidationError('Invalid cursor', [{ path: 'cursor', message: `Missing ${key}` }]);
    out[key] = value;
  }
  return out;
}
