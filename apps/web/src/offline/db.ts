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
}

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
