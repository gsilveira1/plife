import { useInfiniteQuery } from '@tanstack/react-query';
import { SessionPage } from '@personallife/contracts';
import type { TrainingSession } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { linkHistoryQueryKey, useLinkSheet } from './useLinkSheet.ts';

const PAGE_SIZE = 20;

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function formatSessionDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

export interface SessionCardProps {
  session: TrainingSession;
  exerciseName: (exerciseId: string) => string;
}

/** One session of the history, with the sets behind a disclosure. */
export function SessionCard({ session, exerciseName }: SessionCardProps) {
  const groups = new Map<string, TrainingSession['sets']>();
  for (const set of session.sets) {
    const list = groups.get(set.exerciseId) ?? [];
    list.push(set);
    groups.set(set.exerciseId, list);
  }
  return (
    <li className="rounded-card border border-border bg-surface-raised p-4 shadow-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-text">{session.workoutName}</p>
        <p className="text-sm text-text-muted">{formatSessionDate(session.startedAt)}</p>
      </div>
      <p className="text-sm text-text-muted">
        {t('training.historySets', { count: session.sets.length })}
        {' · '}
        {session.finishedAt === null
          ? t('training.historyOpen')
          : session.perceivedEffort !== null
            ? t('training.historyEffort', { value: session.perceivedEffort })
            : session.mode === 'IN_PERSON'
              ? t('training.modeInPerson')
              : t('training.modeSelfGuided')}
        {session.recordedBy === 'TRAINER' ? ` · ${t('training.historyRecordedByTrainer')}` : ''}
      </p>
      {session.sets.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-medium text-primary">
            {t('training.historyDetails')}
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {[...groups.entries()].map(([exerciseId, sets]) => (
              <li key={exerciseId} className="text-sm text-text">
                <p className="font-medium">{exerciseName(exerciseId)}</p>
                <ul className="pl-3 text-text-muted">
                  {sets
                    .slice()
                    .sort((a, b) => a.setNumber - b.setNumber)
                    .map((set) => (
                      <li key={set.id}>
                        {t('training.setLabel', { number: set.setNumber })}:{' '}
                        {set.loadKg === null
                          ? t('training.setValuesNoLoad', { reps: set.reps ?? 0 })
                          : t('training.setValues', { reps: set.reps ?? 0, load: set.loadKg })}
                      </li>
                    ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

export interface HistoryTabProps {
  container: Container;
  token: string;
}

/** Tab "Histórico": infinite list of the sessions of the client (RN16, section 6.1). */
export function HistoryTab({ container, token }: HistoryTabProps) {
  const sheet = useLinkSheet(container, token);
  const history = useInfiniteQuery({
    queryKey: [...linkHistoryQueryKey, token],
    queryFn: ({ pageParam }) =>
      container.http.get(
        `/v1/link/history?limit=${PAGE_SIZE}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
        { schema: SessionPage },
      ),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    networkMode: 'offlineFirst',
  });
  const exerciseName = (exerciseId: string) =>
    sheet.data?.sheet?.exercises.find((e) => e.id === exerciseId)?.name ??
    t('training.exerciseUnknown');

  if (history.isPending) return <Skeleton lines={4} />;
  if (history.isError) {
    return (
      <EmptyState
        title={isHttpError(history.error) ? tError(history.error.code) : t('common.networkError')}
        action={<Button onClick={() => void history.refetch()}>{t('common.retry')}</Button>}
      />
    );
  }
  const sessions = history.data.pages.flatMap((page) => page.items);
  if (sessions.length === 0) {
    return (
      <EmptyState title={t('training.historyEmptyTitle')} body={t('training.historyEmptyBody')} />
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-xl font-bold text-text">{t('link.historyTitle')}</h2>
      <ul className="flex flex-col gap-3">
        {sessions.map((session) => (
          <SessionCard key={session.id} session={session} exerciseName={exerciseName} />
        ))}
      </ul>
      {history.hasNextPage && (
        <Button
          variant="secondary"
          loading={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {t('training.historyLoadMore')}
        </Button>
      )}
    </div>
  );
}
