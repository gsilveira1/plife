import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { LINK_SESSIONS_STORAGE_KEY, PersonalLifeDb } from './db.ts';

let counter = 0;

/** Writes a database with the version 1 schema (entries without an owner), as an old app did. */
async function seedVersion1(
  name: string,
  sessions: Record<string, unknown> | null,
  entries: Array<Record<string, unknown>>,
): Promise<void> {
  const v1 = new Dexie(name);
  v1.version(1).stores({ outbox: 'id, createdAt', cache: 'key, updatedAt' });
  await v1.open();
  if (sessions)
    await v1.table('cache').put({
      key: LINK_SESSIONS_STORAGE_KEY,
      value: JSON.stringify({ state: { sessions, lockedUntil: {} }, version: 0 }),
      updatedAt: 1,
    });
  for (const entry of entries) await v1.table('outbox').add(entry);
  v1.close();
}

function entry(id: string, scope: 'link' | 'user') {
  return {
    id,
    createdAt: 1,
    method: 'POST',
    path: '/x',
    body: null,
    idempotencyKey: id,
    attempts: 0,
    lastError: null,
    scope,
  };
}

describe('PersonalLifeDb version 2 upgrade (A2)', () => {
  it('gives old link entries to the only stored link session', async () => {
    counter += 1;
    const name = `upgrade-one-${counter}`;
    await seedVersion1(name, { 'token-a': { sessionToken: 'jwt' } }, [
      entry('l1', 'link'),
      entry('u1', 'user'),
    ]);
    const db = new PersonalLifeDb(name);
    await db.open();
    expect((await db.outbox.get('l1'))?.owner).toBe('token-a');
    expect((await db.outbox.get('u1'))?.owner).toBeNull();
    db.close();
  });

  it('keeps old link entries without an owner when more than one session is stored', async () => {
    counter += 1;
    const name = `upgrade-many-${counter}`;
    await seedVersion1(name, { 'token-a': {}, 'token-b': {} }, [entry('l1', 'link')]);
    const db = new PersonalLifeDb(name);
    await db.open();
    // No session can prove that it made the entry: no session sends it.
    expect((await db.outbox.get('l1'))?.owner).toBeNull();
    db.close();
  });

  it('keeps old link entries without an owner when the session cache is not readable', async () => {
    counter += 1;
    const name = `upgrade-none-${counter}`;
    await seedVersion1(name, null, [entry('l1', 'link')]);
    const db = new PersonalLifeDb(name);
    await db.open();
    expect((await db.outbox.get('l1'))?.owner).toBeNull();
    db.close();
  });
});
