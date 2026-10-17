import { useInfiniteQuery } from '@tanstack/react-query';
import { SessionPage } from '@personallife/contracts/training-logs';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { SessionCard } from '../training/SessionCard.tsx';
import { linkHistoryQueryKey, useLinkSheet } from './useLinkSheet.ts';

const PAGE_SIZE = 20;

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
