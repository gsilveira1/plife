import { ValidationError } from '../../common/errors/domain-error';

/** Cursor of the session lists: the `startedAt` and the `id` of the last row of the page (section 7.4). */
export interface SessionCursor {
  startedAt: Date;
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeSessionCursor(cursor: SessionCursor): string {
  return Buffer.from(`${cursor.startedAt.toISOString()}|${cursor.id}`, 'utf8').toString(
    'base64url',
  );
}

/** Throws `VALIDATION_FAILED` when the cursor is not one that `encodeSessionCursor` produced. */
export function decodeSessionCursor(raw: string): SessionCursor {
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const [startedAt, id] = text.split('|');
  const date = startedAt ? new Date(startedAt) : null;
  if (!date || Number.isNaN(date.getTime()) || !id || !UUID.test(id)) {
    throw new ValidationError('Invalid cursor', [{ path: 'cursor', message: 'Malformed cursor' }]);
  }
  return { startedAt: date, id };
}
