import { cursorField, keysetPage, pipeCursor } from '../common/pagination/keyset-cursor';

/**
 * Opaque cursor of the admin lists: the id of the last row, base64url encoded.
 * The lists order by `createdAt desc, id desc` and continue after that row with the Prisma cursor.
 */
const ID_CURSOR = pipeCursor({ id: cursorField.uuid });

export function encodeCursor(id: string): string {
  return ID_CURSOR.encode({ id });
}

/** The id of the cursor. A cursor that is not an id starts at the first page. */
export function decodeCursor(cursor: string | undefined): string | undefined {
  if (!cursor) return undefined;
  try {
    return ID_CURSOR.decode(cursor).id;
  } catch {
    return undefined;
  }
}

/** Cuts `rows` (fetched with `limit + 1`) to one page and builds the next cursor. */
export function toPage<T extends { id: string }>(
  rows: T[],
  limit: number,
): { items: T[]; nextCursor: string | null } {
  return keysetPage(rows, limit, (last) => encodeCursor(last.id));
}
