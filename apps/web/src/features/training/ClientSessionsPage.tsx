import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Input } from '../../components/Input.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import {
  activeSheetQueryKey,
  clientSessionsQueryKey,
  fetchActiveSheet,
  fetchClientSessions,
  type SessionFilters,
} from './api.ts';
import { progressPath, recordSessionPath } from './paths.ts';
import { SessionCard } from './SessionCard.tsx';
import { useReportError } from './useReportError.ts';

/** Converts a `yyyy-mm-dd` value of a date input to the local start or end of that day (ISO). */
export function dayBoundary(day: string, edge: 'start' | 'end'): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const time = edge === 'start' ? 'T00:00:00.000' : 'T23:59:59.999';
  const date = new Date(`${day}${time}`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export interface ClientSessionsPageProps {
  container: Container;
  clientId: string;
}

/** `/clients/$clientId/sessions`: the sessions of a client with the sheet and date filters. */
export function ClientSessionsPage({ container, clientId }: ClientSessionsPageProps) {
  const sheetFilterId = useId();
  const [sheetScope, setSheetScope] = useState<'all' | 'active'>('all');
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');

  const activeSheet = useQuery({
    queryKey: activeSheetQueryKey(clientId),
    queryFn: () => fetchActiveSheet(container.http, clientId),
  });
  useReportError(container, activeSheet.error, 'ClientSessionsPage.activeSheet');

  const filters: SessionFilters = {
    sheetId: sheetScope === 'active' ? (activeSheet.data?.id ?? undefined) : undefined,
    from: dayBoundary(fromDay, 'start'),
    to: dayBoundary(toDay, 'end'),
  };
  const sessions = useInfiniteQuery({
    queryKey: clientSessionsQueryKey(clientId, filters),
    queryFn: ({ pageParam }) =>
      fetchClientSessions(container.http, clientId, filters, pageParam || undefined),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  useReportError(container, sessions.error, 'ClientSessionsPage.sessions');

  const exerciseName = (exerciseId: string) =>
    activeSheet.data?.exercises.find((e) => e.id === exerciseId)?.name ??
    t('training.exerciseUnknown');
  const items = sessions.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <PageHeader
        title={t('training.sessionsTitle')}
        subtitle={t('training.sessionsSubtitle')}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to={recordSessionPath(clientId)}
              className="inline-flex min-h-11 items-center rounded-card bg-primary px-4 font-semibold text-primary-fg"
            >
              {t('training.recordSession')}
            </Link>
            <Link
              to={progressPath(clientId)}
              className="inline-flex min-h-11 items-center rounded-card border border-border px-4 font-semibold text-text"
            >
              {t('training.progressLink')}
            </Link>
          </div>
        }
      />
      <form
        className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3"
        aria-label={t('training.sessionsTitle')}
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={sheetFilterId} className="text-sm font-medium text-text">
            {t('training.filterSheet')}
          </label>
          <select
            id={sheetFilterId}
            value={sheetScope}
            onChange={(event) => setSheetScope(event.target.value as 'all' | 'active')}
            className="min-h-12 rounded-card border border-border bg-surface-raised px-3 text-text"
          >
            <option value="all">{t('training.filterAllSheets')}</option>
            <option value="active" disabled={!activeSheet.data}>
              {t('training.filterActiveSheet')}
            </option>
          </select>
        </div>
        <Input
          label={t('training.filterFrom')}
          type="date"
          value={fromDay}
          onChange={(event) => setFromDay(event.target.value)}
        />
        <Input
          label={t('training.filterTo')}
          type="date"
          value={toDay}
          onChange={(event) => setToDay(event.target.value)}
        />
      </form>
      {sessions.isPending && <Skeleton lines={4} />}
      {sessions.isError && (
        <EmptyState
          title={
            isHttpError(sessions.error) ? tError(sessions.error.code) : t('common.networkError')
          }
          action={
            <Button variant="secondary" onClick={() => void sessions.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      )}
      {sessions.isSuccess && items.length === 0 && (
        <EmptyState title={t('training.sessionsEmpty')} />
      )}
      {items.length > 0 && (
        <div className="flex flex-col gap-3">
          <ul className="flex flex-col gap-3">
            {items.map((session) => (
              <SessionCard key={session.id} session={session} exerciseName={exerciseName} />
            ))}
          </ul>
          {sessions.hasNextPage && (
            <Button
              variant="secondary"
              loading={sessions.isFetchingNextPage}
              onClick={() => void sessions.fetchNextPage()}
            >
              {t('training.historyLoadMore')}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
