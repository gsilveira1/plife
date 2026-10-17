import { ValidationError } from '../common/errors/domain-error';

/** Position of the list of clients: ordered by `name, id` (section 7.4, cursor pagination). */
export interface ClientCursor {
  name: string;
  id: string;
}

export function encodeClientCursor(cursor: ClientCursor): string {
  return Buffer.from(JSON.stringify({ n: cursor.name, i: cursor.id }), 'utf8').toString(
    'base64url',
  );
}

/** Decodes a cursor. An unreadable cursor is a 400, not a 500. */
export function decodeClientCursor(raw: string): ClientCursor {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as { n?: unknown }).n === 'string' &&
      typeof (parsed as { i?: unknown }).i === 'string'
    ) {
      return { name: (parsed as { n: string }).n, id: (parsed as { i: string }).i };
    }
  } catch (error) {
    throw new ValidationError('Invalid cursor', [
      { path: 'cursor', message: error instanceof Error ? error.message : 'Unreadable cursor' },
    ]);
  }
  throw new ValidationError('Invalid cursor', [
    { path: 'cursor', message: 'Unknown cursor shape' },
  ]);
}
