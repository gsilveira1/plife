/**
 * Opaque cursor of the admin lists: the id of the last row, base64url encoded.
 * The lists order by `createdAt desc, id desc` and continue after that row with the Prisma cursor.
 */
export function encodeCursor(id: string): string {
  return Buffer.from(id, 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string | undefined): string | undefined {
  if (!cursor) return undefined;
  const id = Buffer.from(cursor, 'base64url').toString('utf8');
  return /^[0-9a-f-]{36}$/i.test(id) ? id : undefined;
}

/** Cuts `rows` (fetched with `limit + 1`) to one page and builds the next cursor. */
export function toPage<T extends { id: string }>(
  rows: T[],
  limit: number,
): { items: T[]; nextCursor: string | null } {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  const nextCursor = rows.length > limit && last ? encodeCursor(last.id) : null;
  return { items, nextCursor };
}
