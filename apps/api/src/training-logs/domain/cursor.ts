import { cursorField, pipeCursor } from '../../common/pagination/keyset-cursor';

/** Cursor of the session lists: the `startedAt` and the `id` of the last row of the page (section 7.4). */
export const SESSION_CURSOR = pipeCursor({ startedAt: cursorField.instant, id: cursorField.uuid });
