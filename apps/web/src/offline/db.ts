/**
 * IndexedDB schema (Dexie 4). Section 6.3: the outbox keeps writes made offline; `cache` keeps
 * persisted store state and small server responses.
 */
import Dexie, { type EntityTable } from 'dexie';
import type { HttpMethod } from '../services/http.ts';

export interface OutboxEntry {
  /** Client-generated UUID. Doubles as the default idempotency key. */
  id: string;
  createdAt: number;
  method: HttpMethod;
  path: string;
  body: unknown;
  idempotencyKey: string;
  attempts: number;
  lastError: string | null;
  /** Bearer scope that must send this entry: a link session or the trainer session. */
  scope: 'link' | 'user';
  /**
   * Key of the link session that made the entry (the link token, the key of the persisted sessions).
   * Only that session sends or discards the entry (shared device, finding A2). `null` for a `user`
   * entry, and for an old link entry that no session can prove it made: no session sends such an entry.
   */
  owner: string | null;
}

/** Key of the persisted link sessions in the `cache` table (see `stores/linkSessionStore.ts`). */
export const LINK_SESSIONS_STORAGE_KEY = 'personallife:link-sessions';

export interface CacheEntry {
  key: string;
  value: unknown;
  updatedAt: number;
}

export class PersonalLifeDb extends Dexie {
  outbox!: EntityTable<OutboxEntry, 'id'>;
  cache!: EntityTable<CacheEntry, 'key'>;

  constructor(name = 'personallife') {
    super(name);
    this.version(1).stores({
      outbox: 'id, createdAt',
      cache: 'key, updatedAt',
    });
    // Version 2 binds each outbox entry to the link session that made it (finding A2).
    this.version(2)
      .stores({
        outbox: 'id, createdAt, owner',
        cache: 'key, updatedAt',
      })
      .upgrade(async (tx) => {
        const row = (await tx.table('cache').get(LINK_SESSIONS_STORAGE_KEY)) as
          CacheEntry | undefined;
        const keys = storedSessionKeys(row?.value);
        // Only one stored session can have made the old link entries. Otherwise no session gets them.
        const legacyOwner = keys.length === 1 ? (keys[0] ?? null) : null;
        await tx
          .table('outbox')
          .toCollection()
          .modify((entry: OutboxEntry) => {
            entry.owner = entry.scope === 'link' ? legacyOwner : null;
          });
      });
  }
}

/** Reads the keys of the persisted link sessions (Zustand `persist` JSON). Bad data gives no keys. */
function storedSessionKeys(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value) as { state?: { sessions?: Record<string, unknown> } };
    const sessions = parsed.state?.sessions;
    return sessions && typeof sessions === 'object' ? Object.keys(sessions) : [];
  } catch (error) {
    console.error('[db] the persisted link sessions are not valid JSON', error);
    return [];
  }
}

let instance: PersonalLifeDb | null = null;

export function getDb(): PersonalLifeDb {
  if (!instance) instance = new PersonalLifeDb();
  return instance;
}

/** Zustand `persist` storage over the `cache` table. Async storage is supported by `createJSONStorage`. */
export function createDexieStorage(db: () => PersonalLifeDb = getDb) {
  return {
    getItem: async (key: string): Promise<string | null> => {
      const row = await db().cache.get(key);
      return typeof row?.value === 'string' ? row.value : null;
    },
    setItem: async (key: string, value: string): Promise<void> => {
      await db().cache.put({ key, value, updatedAt: Date.now() });
    },
    removeItem: async (key: string): Promise<void> => {
      await db().cache.delete(key);
    },
  };
}
