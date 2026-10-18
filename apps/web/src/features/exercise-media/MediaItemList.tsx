import type { ExerciseMedia } from '@personallife/contracts';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Button } from '../../components/Button.tsx';
import { t } from '../../i18n/index.ts';
import { cn } from '../../utils/cn.ts';
import { ExerciseMediaThumb } from './ExerciseMediaThumb.tsx';
import { failReasonLabel, kindLabel, statusLabel } from './labels.ts';

export interface MediaItemListProps {
  items: readonly ExerciseMedia[];
  exerciseName: string;
  /** Without the write callbacks, the list is read only. */
  onMove?: (from: number, to: number) => void;
  onRemove?: (item: ExerciseMedia) => void;
  removing?: string | null;
}

const STATUS_STYLE: Record<ExerciseMedia['status'], string> = {
  PENDING: 'bg-warning text-warning-fg',
  PROCESSING: 'bg-warning text-warning-fg',
  READY: 'bg-success-soft text-success-soft-fg',
  FAILED: 'bg-danger-soft text-danger-soft-fg',
};

function MediaStatus({ item }: { item: ExerciseMedia }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <span
        data-status={item.status}
        className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', STATUS_STYLE[item.status])}
      >
        {statusLabel(item.status)}
      </span>
      {item.status === 'FAILED' && (
        <span className="text-danger">{failReasonLabel(item.failReason)}</span>
      )}
    </p>
  );
}

/**
 * The items of one owner list, in display order. Reorder with drag and drop, or with the up and down
 * buttons (keyboard and screen readers). Remove asks for a confirmation in the row.
 */
export function MediaItemList({
  items,
  exerciseName,
  onMove,
  onRemove,
  removing,
}: MediaItemListProps) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const editable = onMove !== undefined && onRemove !== undefined;
  const listRef = useRef<HTMLOListElement>(null);
  /** R-W4: the item and the direction of the last keyboard move. Its row gets the focus back. */
  const moved = useRef<{ id: string; direction: 'up' | 'down' } | null>(null);
  /** R-W11: the row whose "×" gets the focus back after "Cancelar". */
  const cancelled = useRef<string | null>(null);
  /** R-W11: the removed item and its index. After the list changes, the next row gets the focus. */
  const removed = useRef<{ id: string; index: number } | null>(null);
  const rowOf = (id: string) => listRef.current?.querySelector(`[data-media-id="${id}"]`) ?? null;

  // R-W11: the confirmation gets the focus when it opens; "Cancelar" gives it back to "×".
  useEffect(() => {
    if (confirming) {
      rowOf(confirming)?.querySelector<HTMLElement>('[data-confirm-cancel]')?.focus();
      return;
    }
    const id = cancelled.current;
    cancelled.current = null;
    if (id) rowOf(id)?.querySelector<HTMLElement>('[data-remove]')?.focus();
  }, [confirming]);

  // R-W11: after a remove, focus the "×" of the row that takes the place of the removed one. Until the
  // list read removes the row (or when the remove failed), the "×" of the row itself has the focus.
  useEffect(() => {
    const target = removed.current;
    if (!target || removing === target.id) return;
    const own = rowOf(target.id);
    if (own) {
      own.querySelector<HTMLElement>('[data-remove]')?.focus();
      return;
    }
    removed.current = null;
    const rows = listRef.current?.querySelectorAll<HTMLElement>('[data-media-id]') ?? [];
    rows[Math.min(target.index, rows.length - 1)]
      ?.querySelector<HTMLElement>('[data-remove]')
      ?.focus();
  }, [items, removing]);

  // React moves the row in the DOM, and the pressed button can become disabled (first or last
  // position): both lose the focus. Focus the same button of the moved row, else the other one.
  useEffect(() => {
    const target = moved.current;
    if (!target) return;
    moved.current = null;
    const row = listRef.current?.querySelector(`[data-media-id="${target.id}"]`);
    const other = target.direction === 'up' ? 'down' : 'up';
    const same = row?.querySelector<HTMLButtonElement>(`[data-move="${target.direction}"]`);
    const next =
      same && !same.disabled
        ? same
        : row?.querySelector<HTMLButtonElement>(`[data-move="${other}"]`);
    next?.focus();
  }, [items]);

  const moveByKey = (id: string, from: number, direction: 'up' | 'down') => {
    moved.current = { id, direction };
    onMove?.(from, direction === 'up' ? from - 1 : from + 1);
  };

  const drop = (event: DragEvent<HTMLLIElement>, to: number) => {
    event.preventDefault();
    if (dragFrom !== null && dragFrom !== to) onMove?.(dragFrom, to);
    setDragFrom(null);
  };

  return (
    <ol ref={listRef} className="flex flex-col gap-2">
      {items.map((item, index) => {
        const position = index + 1;
        const label = t('media.itemLabel', { position, kind: kindLabel(item.kind) });
        return (
          <li
            key={item.id}
            data-media-id={item.id}
            draggable={editable}
            onDragStart={editable ? () => setDragFrom(index) : undefined}
            onDragOver={editable ? (event) => event.preventDefault() : undefined}
            onDrop={editable ? (event) => drop(event, index) : undefined}
            onDragEnd={editable ? () => setDragFrom(null) : undefined}
            title={editable ? t('media.dragHandle') : undefined}
            className={cn(
              'flex flex-col gap-2 rounded-card border border-border bg-surface-raised p-2',
              editable && 'cursor-grab',
              dragFrom === index && 'opacity-60',
            )}
          >
            <div className="flex items-center gap-3">
              <ExerciseMediaThumb media={[item]} exerciseName={exerciseName} size="sm" decorative />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-text">{label}</p>
                {item.caption && <p className="text-sm text-text-muted">{item.caption}</p>}
                <MediaStatus item={item} />
              </div>
              {editable && (
                <span className="flex gap-1">
                  <Button
                    variant="ghost"
                    aria-label={t('media.moveUp', { position })}
                    data-move="up"
                    disabled={index === 0}
                    onClick={() => moveByKey(item.id, index, 'up')}
                  >
                    ↑
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={t('media.moveDown', { position })}
                    data-move="down"
                    disabled={index === items.length - 1}
                    onClick={() => moveByKey(item.id, index, 'down')}
                  >
                    ↓
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={t('media.remove', { position })}
                    data-remove
                    onClick={() => setConfirming(item.id)}
                  >
                    ×
                  </Button>
                </span>
              )}
            </div>
            {editable && confirming === item.id && (
              <div
                role="group"
                aria-label={t('media.removeTitle')}
                className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-warning p-2 text-sm text-warning-fg"
              >
                <span>
                  <strong>{t('media.removeTitle')}</strong> {t('media.removeBody')}
                </span>
                <span className="flex gap-2">
                  <Button
                    variant="ghost"
                    data-confirm-cancel
                    onClick={() => {
                      cancelled.current = item.id;
                      setConfirming(null);
                    }}
                  >
                    {t('common.cancel')}
                  </Button>
                  <Button
                    variant="danger"
                    loading={removing === item.id}
                    onClick={() => {
                      removed.current = { id: item.id, index };
                      setConfirming(null);
                      onRemove(item);
                    }}
                  >
                    {t('media.removeConfirm')}
                  </Button>
                </span>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
