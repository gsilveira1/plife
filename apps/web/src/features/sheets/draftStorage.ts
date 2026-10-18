/**
 * Autosave of the sheet builder in the IndexedDB `cache` table (section 6.3), so a reload or a closed
 * tab never loses a sheet in progress. One row for each sheet (or for each new sheet of a client).
 */
import { useCallback, useEffect, useRef } from 'react';
import { getDb, type PersonalLifeDb } from '../../offline/db.ts';
import type { BuilderState } from './builder.ts';

export const DRAFT_PREFIX = 'personallife:sheet-draft:';

export function draftKey(target: { sheetId: string } | { clientId: string }): string {
  return 'sheetId' in target
    ? `${DRAFT_PREFIX}sheet:${target.sheetId}`
    : `${DRAFT_PREFIX}new:${target.clientId}`;
}

export interface SheetDraft {
  state: BuilderState;
  /** Version of the sheet the draft was taken from (null for a new sheet). */
  version: number | null;
  updatedAt: number;
}

function isDraft(value: unknown): value is SheetDraft {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v['updatedAt'] === 'number' && typeof v['state'] === 'object' && v['state'] !== null
  );
}

export async function loadDraft(
  key: string,
  db: () => PersonalLifeDb = getDb,
): Promise<SheetDraft | null> {
  try {
    const row = await db().cache.get(key);
    return row && isDraft(row.value) ? row.value : null;
  } catch (error) {
    console.error('[sheets] cannot read the local draft', error);
    return null;
  }
}

export async function saveDraft(
  key: string,
  draft: SheetDraft,
  db: () => PersonalLifeDb = getDb,
): Promise<void> {
  try {
    await db().cache.put({ key, value: draft, updatedAt: draft.updatedAt });
  } catch (error) {
    console.error('[sheets] cannot write the local draft', error);
  }
}

export async function clearDraft(key: string, db: () => PersonalLifeDb = getDb): Promise<void> {
  try {
    await db().cache.delete(key);
  } catch (error) {
    console.error('[sheets] cannot delete the local draft', error);
  }
}

export interface DraftAutosave {
  /**
   * Stops the autosave for good and deletes the draft row. A pending debounce timer does not write,
   * and the delete waits for a write that is in progress. Call it after a successful save.
   */
  stopAndClear: () => Promise<void>;
}

/** Writes `state` to the draft row after it stays unchanged for `delayMs`. Off until `enabled`. */
export function useAutosaveDraft(
  key: string,
  state: BuilderState,
  version: number | null,
  enabled: boolean,
  delayMs = 400,
  db: () => PersonalLifeDb = getDb,
): DraftAutosave {
  const first = useRef(true);
  const stopped = useRef(false);
  const lastWrite = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (!enabled || stopped.current) return;
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = setTimeout(() => {
      // `stopAndClear` does not cancel this timer. Examine the flag when the timer expires.
      if (stopped.current) return;
      lastWrite.current = saveDraft(key, { state, version, updatedAt: Date.now() }, db);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [key, state, version, enabled, delayMs, db]);
  const stopAndClear = useCallback(async () => {
    stopped.current = true;
    await lastWrite.current;
    await clearDraft(key, db);
  }, [key, db]);
  return { stopAndClear };
}
