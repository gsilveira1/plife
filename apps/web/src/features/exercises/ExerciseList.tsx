import type { Exercise } from '@personallife/contracts';
import { useEffect, useRef } from 'react';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import { isHttpError } from '../../services/http.ts';
import { useExercisesInfinite, type ExerciseFilters } from './api.ts';
import { equipmentLabel, muscleLabel } from './labels.ts';

export interface ExerciseListProps {
  filters: ExerciseFilters;
  onSelect: (exercise: Exercise) => void;
  /** Text of the action on each row. Default: the row opens the detail. */
  actionLabel?: string;
}

export function ExerciseChips({ exercise }: { exercise: Exercise }) {
  return (
    <span className="flex flex-wrap gap-1 text-xs">
      <span className="rounded-full bg-primary-soft px-2 py-0.5 text-primary-soft-fg">
        {exercise.tenantId === null
          ? t('sheets.exercises.platformChip')
          : t('sheets.exercises.tenantChip')}
      </span>
      {!exercise.active && (
        <span className="rounded-full bg-warning px-2 py-0.5 text-warning-fg">
          {t('sheets.exercises.inactiveChip')}
        </span>
      )}
      {exercise.primaryMuscles.slice(0, 2).map((m) => (
        <span key={m} className="rounded-full bg-surface-sunken px-2 py-0.5 text-text-muted">
          {muscleLabel(m)}
        </span>
      ))}
      {exercise.equipment && (
        <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-text-muted">
          {equipmentLabel(exercise.equipment)}
        </span>
      )}
    </span>
  );
}

/** Infinite list of the library: a sentinel loads the next page; a button is the fallback. */
export function ExerciseList({ filters, onSelect, actionLabel }: ExerciseListProps) {
  const query = useExercisesInfinite(filters);
  const sentinel = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !hasNextPage || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (query.isPending) return <Skeleton lines={6} />;
  if (query.isError) {
    const message = isHttpError(query.error) ? tError(query.error.code) : t('common.networkError');
    return (
      <EmptyState
        title={message}
        action={
          <Button variant="secondary" onClick={() => void query.refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  const items = query.data.pages.flatMap((p) => p.items);
  if (items.length === 0)
    return (
      <EmptyState title={t('sheets.exercises.emptyTitle')} body={t('sheets.exercises.emptyBody')} />
    );
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-surface-raised">
        {items.map((exercise) => (
          <li key={exercise.id}>
            <button
              type="button"
              onClick={() => onSelect(exercise)}
              aria-label={actionLabel ? `${actionLabel}: ${exercise.name}` : undefined}
              className="flex min-h-14 w-full flex-col items-start gap-1 px-4 py-2 text-left hover:bg-surface-sunken"
            >
              <span className="font-medium text-text">{exercise.name}</span>
              <ExerciseChips exercise={exercise} />
            </button>
          </li>
        ))}
      </ul>
      <div ref={sentinel} aria-hidden="true" />
      {hasNextPage && (
        <Button
          variant="secondary"
          loading={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {t('sheets.exercises.loadMore')}
        </Button>
      )}
    </div>
  );
}
