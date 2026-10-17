/**
 * Offline outbox (section 6.3).
 * - `enqueue` stores a write with a client UUID and an idempotency key.
 * - `flush` sends the entries in order. A network error stops the flush and keeps the entry.
 *   A retryable HTTP error (5xx, 408, 429) counts one attempt and stops. A non-retryable HTTP error
 *   stops the flush, keeps the entry, and surfaces the error so the user can discard it.
 *   A 409 `IDEMPOTENCY_KEY_REUSED` means the server already has the write: the entry is removed.
 * - `startOutboxTriggers` flushes on `online`, on `visibilitychange` (visible), on app boot,
 *   on a Background Sync message from the service worker, and registers the sync tag when available.
 */
import type { HttpClient, HttpMethod } from '../services/http.ts';
import { HttpError, NetworkError } from '../services/http.ts';
import { getDb, type OutboxEntry, type PersonalLifeDb } from './db.ts';

export const OUTBOX_SYNC_TAG = 'personallife-outbox';

export interface EnqueueInput {
  method: HttpMethod;
  path: string;
  body?: unknown;
  idempotencyKey?: string;
  scope?: OutboxEntry['scope'];
  id?: string;
}

export type FlushResult =
  | { status: 'idle'; sent: number }
  | { status: 'done'; sent: number }
  | { status: 'offline'; sent: number; pending: number }
  | { status: 'retry-later'; sent: number; pending: number; entryId: string; message: string }
  | {
      status: 'blocked';
      sent: number;
      pending: number;
      entryId: string;
      code: string | undefined;
      message: string;
    };

export interface OutboxDeps {
  db?: () => PersonalLifeDb;
  http: HttpClient;
  /** Only entries of this scope are sent. Default: all. */
  scope?: OutboxEntry['scope'];
  onProgress?: (pending: number) => void;
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    return crypto.randomUUID();
  // Fallback for very old WebViews: not cryptographically strong, but unique enough for an idempotency key.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export async function enqueue(
  input: EnqueueInput,
  db: () => PersonalLifeDb = getDb,
): Promise<OutboxEntry> {
  const id = input.id ?? uuid();
  const entry: OutboxEntry = {
    id,
    createdAt: Date.now(),
    method: input.method,
    path: input.path,
    body: input.body,
    idempotencyKey: input.idempotencyKey ?? id,
    attempts: 0,
    lastError: null,
    scope: input.scope ?? 'link',
  };
  await db().outbox.add(entry);
  return entry;
}

export async function pendingCount(
  db: () => PersonalLifeDb = getDb,
  scope?: OutboxEntry['scope'],
): Promise<number> {
  if (!scope) return db().outbox.count();
  return db()
    .outbox.filter((e) => e.scope === scope)
    .count();
}

export async function discard(id: string, db: () => PersonalLifeDb = getDb): Promise<void> {
  await db().outbox.delete(id);
}

let inFlight: Promise<FlushResult> | null = null;

/** Sends the pending entries in creation order. Concurrent calls share one run. */
export function flush(deps: OutboxDeps): Promise<FlushResult> {
  if (inFlight) return inFlight;
  inFlight = run(deps).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function run(deps: OutboxDeps): Promise<FlushResult> {
  const db = deps.db ?? getDb;
  let entries = await db().outbox.orderBy('createdAt').toArray();
  if (deps.scope) entries = entries.filter((e) => e.scope === deps.scope);
  if (entries.length === 0) return { status: 'idle', sent: 0 };
  let sent = 0;
  for (const entry of entries) {
    try {
      await deps.http.request(entry.method, entry.path, {
        body: entry.body,
        idempotencyKey: entry.idempotencyKey,
      });
      await db().outbox.delete(entry.id);
      sent += 1;
      deps.onProgress?.(entries.length - sent);
    } catch (error) {
      const pending = entries.length - sent;
      if (error instanceof NetworkError) {
        return { status: 'offline', sent, pending };
      }
      if (error instanceof HttpError && error.code === 'IDEMPOTENCY_KEY_REUSED') {
        // The server already has this write (an earlier attempt got lost after the server stored it).
        await db().outbox.delete(entry.id);
        sent += 1;
        continue;
      }
      const message = error instanceof Error ? error.message : String(error);
      await db().outbox.update(entry.id, { attempts: entry.attempts + 1, lastError: message });
      if (error instanceof HttpError && error.retryable) {
        return { status: 'retry-later', sent, pending, entryId: entry.id, message };
      }
      console.error('[outbox] entry blocked by a non-retryable error', {
        entryId: entry.id,
        message,
      });
      return {
        status: 'blocked',
        sent,
        pending,
        entryId: entry.id,
        code: error instanceof HttpError ? error.code : undefined,
        message,
      };
    }
  }
  return { status: 'done', sent };
}

export interface TriggerDeps {
  flush: () => Promise<unknown>;
  target?: Window;
  swContainer?: ServiceWorkerContainer | undefined;
}

/** Installs the flush triggers. Returns a function that removes them. */
export function startOutboxTriggers(deps: TriggerDeps): () => void {
  const target = deps.target ?? (typeof window !== 'undefined' ? window : undefined);
  if (!target) return () => undefined;
  const doc = target.document;
  const onOnline = () => void deps.flush();
  const onVisible = () => {
    if (doc.visibilityState === 'visible') void deps.flush();
  };
  const onMessage = (event: MessageEvent) => {
    if (event.data && (event.data as { type?: string }).type === 'outbox-sync') void deps.flush();
  };
  target.addEventListener('online', onOnline);
  doc.addEventListener('visibilitychange', onVisible);
  const sw = deps.swContainer ?? target.navigator?.serviceWorker;
  sw?.addEventListener('message', onMessage);
  void deps.flush();
  return () => {
    target.removeEventListener('online', onOnline);
    doc.removeEventListener('visibilitychange', onVisible);
    sw?.removeEventListener('message', onMessage);
  };
}

/** Asks the service worker to wake the app when the network returns (Chromium only). */
export async function registerBackgroundSync(
  swContainer: ServiceWorkerContainer | undefined = globalThis.navigator?.serviceWorker,
): Promise<boolean> {
  if (!swContainer) return false;
  try {
    const registration = await swContainer.ready;
    if (!registration.sync) return false;
    await registration.sync.register(OUTBOX_SYNC_TAG);
    return true;
  } catch (error) {
    console.warn('[outbox] background sync registration failed', error);
    return false;
  }
}
