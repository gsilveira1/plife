import type { ExerciseMedia } from '@personallife/contracts';
import { useState, type DragEvent } from 'react';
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

  const drop = (event: DragEvent<HTMLLIElement>, to: number) => {
    event.preventDefault();
    if (dragFrom !== null && dragFrom !== to) onMove?.(dragFrom, to);
    setDragFrom(null);
  };

  return (
    <ol className="flex flex-col gap-2">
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
                    disabled={index === 0}
                    onClick={() => onMove(index, index - 1)}
                  >
                    ↑
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={t('media.moveDown', { position })}
                    disabled={index === items.length - 1}
                    onClick={() => onMove(index, index + 1)}
                  >
                    ↓
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={t('media.remove', { position })}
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
                  <Button variant="ghost" onClick={() => setConfirming(null)}>
                    {t('common.cancel')}
                  </Button>
                  <Button
                    variant="danger"
                    loading={removing === item.id}
                    onClick={() => {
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
