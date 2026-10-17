/**
 * Offline outbox (section 6.3).
 * - `enqueue` stores a write with a client UUID, an idempotency key, and the link session that owns it.
 * - `flush` sends the entries of one owner in order. A shared device can keep entries of more than one
 *   link session: a flush sends only the entries of the current session, and the entries of the other
 *   sessions stay queued until their session is current again (finding A2).
 *   A network error stops the flush and keeps the entry. A retryable HTTP error (5xx, 408, 429) counts
 *   one attempt and stops. A non-retryable HTTP error stops the flush, keeps the entry, and surfaces the
 *   error so the user can discard it.
 *   A 422 `IDEMPOTENCY_KEY_REUSED` means that the server already stored a write with this key and a
 *   different body. A retry can never succeed, so the entry is removed and the event goes to telemetry.
 * - Blocked entries, retries, removed entries, and discards go to telemetry (ids, counts, and codes only).
 * - `startOutboxTriggers` flushes on `online`, on `visibilitychange` (visible), on app boot,
 *   on a Background Sync message from the service worker, and registers the sync tag when available.
 */
import type { HttpClient, HttpMethod } from '../services/http.ts';
import { HttpError, NetworkError } from '../services/http.ts';
import type { Telemetry } from '../services/telemetry.ts';
import { getDb, type OutboxEntry, type PersonalLifeDb } from './db.ts';

export const OUTBOX_SYNC_TAG = 'personallife-outbox';

export interface EnqueueInput {
  method: HttpMethod;
  path: string;
  body?: unknown;
  idempotencyKey?: string;
  scope?: OutboxEntry['scope'];
  /** Link session that makes the write. Mandatory for a `link` entry. */
  owner?: string | null;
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
  /** Sends the entries. For `link` entries it must send with the token of `owner`. */
  http: HttpClient;
  /** Only entries of this scope are sent. Default: all. */
  scope?: OutboxEntry['scope'];
  /** Key of the current link session. Only `link` entries of this owner are sent. */
  owner?: string | null;
  telemetry?: Telemetry;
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

/** Short id of an entry for telemetry. The scrubber redacts long token-like values. */
export function telemetryId(id: string): string {
  return id.slice(0, 8);
}

/** Path template for telemetry: ids become `:id`. */
export function telemetryPath(path: string): string {
  return path.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id');
}

/** True when `owner` may send or discard the entry. */
function ownedBy(entry: OutboxEntry, owner: string | null | undefined): boolean {
  if (entry.scope === 'user') return true;
  return owner !== undefined && owner !== null && entry.owner === owner;
}

export async function enqueue(
  input: EnqueueInput,
  db: () => PersonalLifeDb = getDb,
): Promise<OutboxEntry> {
  const id = input.id ?? uuid();
  const scope = input.scope ?? 'link';
  const owner = scope === 'link' ? (input.owner ?? null) : null;
  if (scope === 'link' && !owner)
    throw new Error('A link outbox entry needs the owner link session');
  const entry: OutboxEntry = {
    id,
    createdAt: Date.now(),
    method: input.method,
    path: input.path,
    body: input.body,
    idempotencyKey: input.idempotencyKey ?? id,
    attempts: 0,
    lastError: null,
    scope,
    owner,
  };
  await db().outbox.add(entry);
  return entry;
}

/** Number of entries in the outbox. With `owner`, only the `link` entries of that session count. */
export async function pendingCount(
  db: () => PersonalLifeDb = getDb,
  scope?: OutboxEntry['scope'],
  owner?: string | null,
): Promise<number> {
  if (!scope) return db().outbox.count();
  return db()
    .outbox.filter(
      (e) => e.scope === scope && (scope === 'user' || owner === undefined || e.owner === owner),
    )
    .count();
}

export interface DiscardOptions {
  db?: () => PersonalLifeDb;
  /** Current link session. A session can discard only its own entries. */
  owner: string | null;
  telemetry?: Telemetry;
}

/** Removes one entry after the user decides to give it up. Throws if the entry is of another session. */
export async function discard(id: string, options: DiscardOptions): Promise<void> {
  const db = options.db ?? getDb;
  const entry = await db().outbox.get(id);
  if (!entry) return;
  if (!ownedBy(entry, options.owner))
    throw new Error('The outbox entry belongs to another session and cannot be discarded');
  await db().outbox.delete(id);
  options.telemetry?.trackEvent('outbox.discard', {
    'outbox.entry': telemetryId(entry.id),
    'http.method': entry.method,
    'http.path': telemetryPath(entry.path),
  });
}

const inFlight = new Map<string, Promise<FlushResult>>();

/** Sends the pending entries in creation order. Concurrent calls for the same owner share one run. */
export function flush(deps: OutboxDeps): Promise<FlushResult> {
  const key = `${deps.scope ?? '*'}:${deps.owner ?? ''}`;
  const running = inFlight.get(key);
  if (running) return running;
  const next = run(deps).finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, next);
  return next;
}

async function run(deps: OutboxDeps): Promise<FlushResult> {
  const db = deps.db ?? getDb;
  let all = await db().outbox.orderBy('createdAt').toArray();
  if (deps.scope) all = all.filter((e) => e.scope === deps.scope);
  const orphans = all.filter((e) => e.scope === 'link' && e.owner === null).length;
  if (orphans > 0) deps.telemetry?.trackEvent('outbox.orphaned', { 'outbox.size': orphans });
  const entries = all.filter((e) => ownedBy(e, deps.owner));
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
      const attributes = {
        'outbox.entry': telemetryId(entry.id),
        'outbox.size': pending,
        'http.method': entry.method,
        'http.path': telemetryPath(entry.path),
        'http.status': error instanceof HttpError ? error.status : undefined,
        'error.code': error instanceof HttpError ? error.code : undefined,
      };
      if (error instanceof HttpError && error.code === 'IDEMPOTENCY_KEY_REUSED') {
        // The server keeps a different write under this key (422). The stored write wins.
        await db().outbox.delete(entry.id);
        deps.telemetry?.trackEvent('outbox.key-reused', attributes);
        sent += 1;
        continue;
      }
      const message = error instanceof Error ? error.message : String(error);
      await db().outbox.update(entry.id, { attempts: entry.attempts + 1, lastError: message });
      if (error instanceof HttpError && error.retryable) {
        deps.telemetry?.trackEvent('outbox.retry-later', attributes);
        return { status: 'retry-later', sent, pending, entryId: entry.id, message };
      }
      if (deps.telemetry) deps.telemetry.trackError(error, { ...attributes, component: 'outbox' });
      else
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
