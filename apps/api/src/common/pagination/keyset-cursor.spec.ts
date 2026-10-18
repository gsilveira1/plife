import { describe, expect, it } from 'vitest';
import type { DomainError } from '../errors/domain-error';
import { ValidationError } from '../errors/domain-error';
import { NAME_ID_CURSOR, cursorField, jsonCursor, keysetPage, pipeCursor } from './keyset-cursor';

const ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60';
const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');

function expectInvalid(decode: () => unknown): void {
  try {
    decode();
    expect.unreachable('the cursor must be refused');
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as DomainError).code).toBe('VALIDATION_FAILED');
    expect((error as DomainError).status).toBe(400);
  }
}

describe('keyset cursor: JSON layout', () => {
  it('keeps the wire format of the name lists (`{"n":...,"i":...}`, base64url)', () => {
    const cursor = { name: 'Ana Ção', id: ID };
    const encoded = NAME_ID_CURSOR.encode(cursor);
    expect(encoded).toBe(b64(JSON.stringify({ n: 'Ana Ção', i: ID })));
    expect(encoded).not.toContain('=');
    expect(NAME_ID_CURSOR.decode(encoded)).toEqual(cursor);
  });

  it('keeps the wire format of the sheet list (`{"c":<ISO>,"i":...}`)', () => {
    const codec = jsonCursor(
      { createdAt: cursorField.instant, id: cursorField.text },
      { createdAt: 'c', id: 'i' },
    );
    const createdAt = new Date('2026-10-18T10:00:00.123Z');
    const encoded = codec.encode({ createdAt, id: ID });
    expect(encoded).toBe(b64(JSON.stringify({ c: createdAt.toISOString(), i: ID })));
    expect(codec.decode(encoded)).toEqual({ createdAt, id: ID });
    expectInvalid(() => codec.decode(b64(JSON.stringify({ c: 'not-a-date', i: ID }))));
  });

  it('refuses a cursor that is not base64url JSON, not an object, or without a string key', () => {
    expectInvalid(() => NAME_ID_CURSOR.decode('not-base64-json'));
    expectInvalid(() => NAME_ID_CURSOR.decode(b64('[1]')));
    expectInvalid(() => NAME_ID_CURSOR.decode(b64('null')));
    expectInvalid(() => NAME_ID_CURSOR.decode(b64('{"x":1}')));
    expectInvalid(() => NAME_ID_CURSOR.decode(b64(JSON.stringify({ n: 'x' }))));
    expectInvalid(() => NAME_ID_CURSOR.decode(b64(JSON.stringify({ n: 1, i: ID }))));
    // The id goes to a `uuid` column: another text is a 400, not a 500 of PostgreSQL.
    expectInvalid(() => NAME_ID_CURSOR.decode(b64(JSON.stringify({ n: 'Ana', i: 'not-a-uuid' }))));
  });
});

describe('keyset cursor: pipe layout', () => {
  const codec = pipeCursor({ startedAt: cursorField.instant, id: cursorField.uuid });

  it('keeps the wire format of the session and assessment lists (`<ISO>|<id>`)', () => {
    const startedAt = new Date('2026-10-17T10:00:00.123Z');
    const encoded = codec.encode({ startedAt, id: ID });
    expect(encoded).toBe(b64(`${startedAt.toISOString()}|${ID}`));
    expect(codec.decode(encoded)).toEqual({ startedAt, id: ID });
  });

  it('keeps the wire format of a one-field cursor (the id only)', () => {
    const ids = pipeCursor({ id: cursorField.uuid });
    expect(ids.encode({ id: ID })).toBe(b64(ID));
    expect(ids.decode(b64(ID))).toEqual({ id: ID });
  });

  it('refuses a bad time, a bad id, and a wrong number of parts', () => {
    for (const raw of [
      '',
      'abc',
      b64('not-a-date|not-an-id'),
      b64(`2026-10-17T10:00:00.000Z|not-an-id`),
      b64(`not-a-date|${ID}`),
      b64(`2026-10-17T10:00:00.000Z|${ID}|extra`),
    ]) {
      expectInvalid(() => codec.decode(raw));
    }
  });

  it('checks a text field against its pattern', () => {
    const jobs = pipeCursor({
      time: cursorField.matching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/),
      id: cursorField.uuid,
    });
    const encoded = jobs.encode({ time: '2026-10-18T10:00:00.123456Z', id: ID });
    expect(encoded).toBe(b64(`2026-10-18T10:00:00.123456Z|${ID}`));
    expect(jobs.decode(encoded).time).toBe('2026-10-18T10:00:00.123456Z');
    expectInvalid(() => jobs.decode(b64(`2026-10-18T10:00:00.123Z|${ID}`)));
  });
});

describe('keysetPage', () => {
  it('cuts the rows to the limit and points the cursor at the last item of the page', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(keysetPage(rows, 2, (last) => `after:${last.id}`)).toEqual({
      items: [{ id: 'a' }, { id: 'b' }],
      nextCursor: 'after:b',
    });
    expect(keysetPage(rows, 3, () => 'x').nextCursor).toBeNull();
    expect(keysetPage([], 3, () => 'x')).toEqual({ items: [], nextCursor: null });
  });
});
