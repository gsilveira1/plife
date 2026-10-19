import { cursorField, pipeCursor } from '../common/pagination/keyset-cursor';

/** Opaque cursor of the assessment list: `performedAt` and `id` of the last item, base64url. */
export const ASSESSMENT_CURSOR = pipeCursor({
  performedAt: cursorField.instant,
  id: cursorField.uuid,
});
