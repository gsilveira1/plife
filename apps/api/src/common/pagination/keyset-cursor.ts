import { ValidationError } from '../errors/domain-error';

/**
 * The opaque cursors of the lists (section 7.4, keyset pagination; finding A10: one codec, not one copy for
 * each list). A cursor holds the sort keys of the last row of a page, base64url encoded. A cursor that the
 * codec did not make is a 400 `VALIDATION_FAILED`, never a 500 of the database.
 */

/** One sort key of a cursor: its text in the cursor and its value in the query. */
export interface CursorField<T> {
  /** The value of the text, or undefined when the text is not a valid value. */
  read(text: string): T | undefined;
  write(value: T): string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function matching(pattern: RegExp): CursorField<string> {
  return { read: (text) => (pattern.test(text) ? text : undefined), write: (value) => value };
}

export const cursorField = {
  /** Any text, for example a name. */
  text: { read: (text) => text, write: (value) => value } satisfies CursorField<string>,
  /** A UUID. The key goes to a `uuid` column, so another text must not reach the query. */
  uuid: matching(UUID_PATTERN),
  /** An instant as ISO 8601 (`toISOString`). */
  instant: {
    read: (text) => {
      const date = new Date(text);
      return Number.isNaN(date.getTime()) ? undefined : date;
    },
    write: (value) => value.toISOString(),
  } satisfies CursorField<Date>,
  /** A text with a fixed format, for example the microsecond time of pg-boss. */
  matching,
};

type CursorFields = Record<string, CursorField<unknown>>;

/** The decoded value of a cursor with the fields `F`. */
export type CursorValue<F extends CursorFields> = {
  [K in keyof F]: F[K] extends CursorField<infer T> ? T : never;
};

export interface KeysetCursor<T> {
  encode(value: T): string;
  /** Throws `VALIDATION_FAILED` when the cursor is not one that `encode` made. */
  decode(raw: string): T;
}

export function invalidCursor(): ValidationError {
  return new ValidationError('Invalid cursor', [{ path: 'cursor', message: 'Malformed cursor' }]);
}

function toBase64url(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64url');
}

function fromBase64url(raw: string): string {
  return Buffer.from(raw, 'base64url').toString('utf8');
}

function readField<T>(field: CursorField<T>, text: unknown): T {
  if (typeof text !== 'string') throw invalidCursor();
  const value = field.read(text);
  if (value === undefined) throw invalidCursor();
  return value;
}

/**
 * A cursor as a JSON object: `keys` gives the short key of each field in the JSON
 * (for example `{ "n": "<name>", "i": "<id>" }`). Other keys of the object are ignored.
 */
export function jsonCursor<F extends CursorFields>(
  fields: F,
  keys: { readonly [K in keyof F]: string },
): KeysetCursor<CursorValue<F>> {
  const names = Object.keys(fields) as (keyof F & string)[];
  return {
    encode(value) {
      const json: Record<string, string> = {};
      for (const name of names) json[keys[name]] = fields[name]!.write(value[name]);
      return toBase64url(JSON.stringify(json));
    },
    decode(raw) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(fromBase64url(raw));
      } catch {
        throw invalidCursor();
      }
      if (!parsed || typeof parsed !== 'object') throw invalidCursor();
      const record = parsed as Record<string, unknown>;
      const value = {} as Record<string, unknown>;
      for (const name of names) value[name] = readField(fields[name]!, record[keys[name]]);
      return value as CursorValue<F>;
    },
  };
}

/**
 * A cursor as the texts of the fields joined with `|`, in the order of `fields`
 * (for example `<ISO instant>|<id>`). A cursor with one field is the text of that field only.
 */
export function pipeCursor<F extends CursorFields>(fields: F): KeysetCursor<CursorValue<F>> {
  const names = Object.keys(fields) as (keyof F & string)[];
  return {
    encode(value) {
      return toBase64url(names.map((name) => fields[name]!.write(value[name])).join('|'));
    },
    decode(raw) {
      const parts = fromBase64url(raw).split('|');
      if (parts.length !== names.length) throw invalidCursor();
      const value = {} as Record<string, unknown>;
      names.forEach((name, index) => {
        value[name] = readField(fields[name]!, parts[index]);
      });
      return value as CursorValue<F>;
    },
  };
}

/**
 * The `name, id` cursor of the lists ordered by name: the clients, the service plans, and the exercises.
 * The id goes to a `uuid` column, so an id that is not a UUID is a 400, not a database error (500).
 */
export const NAME_ID_CURSOR = jsonCursor(
  { name: cursorField.text, id: cursorField.uuid },
  { name: 'n', id: 'i' },
);
export type NameIdCursor = CursorValue<{ name: CursorField<string>; id: CursorField<string> }>;

/**
 * Cuts `rows` (read with `limit + 1`) to one page. The next cursor points at the last row of the page,
 * and it is null when no row follows.
 */
export function keysetPage<T>(
  rows: readonly T[],
  limit: number,
  cursorOf: (last: T) => string,
): { items: T[]; nextCursor: string | null } {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return { items, nextCursor: rows.length > limit && last !== undefined ? cursorOf(last) : null };
}
