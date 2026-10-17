import { ValidationError } from '../common/errors/domain-error';

export interface AssessmentCursor {
  performedAt: Date;
  id: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Opaque cursor of the assessment list: `performedAt` and `id` of the last item, base64url. */
export function encodeCursor(cursor: AssessmentCursor): string {
  return Buffer.from(`${cursor.performedAt.toISOString()}|${cursor.id}`).toString('base64url');
}

export function decodeCursor(value: string): AssessmentCursor {
  const [iso, id] = Buffer.from(value, 'base64url').toString('utf8').split('|');
  const performedAt = iso ? new Date(iso) : new Date(Number.NaN);
  if (!id || !UUID_PATTERN.test(id) || Number.isNaN(performedAt.getTime()))
    throw new ValidationError('Invalid cursor', [{ path: 'cursor', message: 'Invalid cursor' }]);
  return { performedAt, id };
}
