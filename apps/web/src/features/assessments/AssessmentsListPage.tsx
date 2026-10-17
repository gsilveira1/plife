import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { AssessmentType } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { assessmentKeys, fetchAssessments, fetchClient, fetchEvolution } from './api.ts';
import { AssessmentCard } from './AssessmentCard.tsx';
import { EvolutionChart } from './EvolutionChart.tsx';

export interface AssessmentsListPageProps {
  container: Container;
  clientId: string;
  onNew: (type: AssessmentType) => void;
  onOpen: (assessmentId: string) => void;
  onBack: () => void;
}

type Filter = 'ALL' | AssessmentType;
const FILTERS: Filter[] = ['ALL', 'SKINFOLD', 'POSTURE'];

function filterLabel(filter: Filter): string {
  if (filter === 'SKINFOLD') return t('assessments.tabSkinfold');
  if (filter === 'POSTURE') return t('assessments.tabPosture');
  return t('assessments.tabAll');
}

/** History of the client by type with the entitlement state (RN29, RN30) and the evolution chart. */
export function AssessmentsListPage({
  container,
  clientId,
  onNew,
  onOpen,
  onBack,
}: AssessmentsListPageProps) {
  const [filter, setFilter] = useState<Filter>('ALL');
  const client = useQuery({
    queryKey: assessmentKeys.client(clientId),
    queryFn: () => fetchClient(container.http, clientId),
  });
  const type = filter === 'ALL' ? undefined : filter;
  const list = useInfiniteQuery({
    queryKey: assessmentKeys.list(clientId, type),
    queryFn: ({ pageParam }) =>
      fetchAssessments(container.http, clientId, { type, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const evolution = useQuery({
    queryKey: assessmentKeys.evolution(clientId),
    queryFn: () => fetchEvolution(container.http, clientId),
  });

  const flags = client.data?.entitlements;
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const errorOf = (error: unknown) =>
    isHttpError(error) ? tError(error.code) : t('common.networkError');

  const newButton = (assessmentType: AssessmentType) => {
    const enabled = flags ? flags[`${assessmentType}_ASSESSMENT`] : false;
    const hintId = `new-${assessmentType}-hint`;
    return (
      <div className="flex flex-col gap-1">
        <Button
          variant={enabled ? 'primary' : 'secondary'}
          disabled={!enabled}
          aria-describedby={enabled ? undefined : hintId}
          onClick={() => onNew(assessmentType)}
        >
          {assessmentType === 'SKINFOLD'
            ? t('assessments.newSkinfold')
            : t('assessments.newPosture')}
        </Button>
        <span className="text-xs text-text-muted">
          {enabled ? t('assessments.flagOnBadge') : t('assessments.flagOffBadge')}
        </span>
        {!enabled && flags && (
          <span id={hintId} className="text-xs text-text-muted">
            {t('assessments.flagOffHint')}
          </span>
        )}
      </div>
    );
  };

  return (
    <>
      <PageHeader
        title={t('assessments.title')}
        subtitle={client.data?.name ?? t('assessments.subtitle')}
        leading={
          <Button variant="ghost" onClick={onBack}>
            {t('assessments.backToClient')}
          </Button>
        }
      />
      {client.isError && (
        <p role="alert" className="text-sm text-danger">
          {errorOf(client.error)}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {newButton('SKINFOLD')}
        {newButton('POSTURE')}
      </div>
      <section
        aria-labelledby="evolution-title"
        className="mt-6 rounded-card border border-border bg-surface-raised p-4"
      >
        <h2 id="evolution-title" className="text-lg font-semibold text-text">
          {t('assessments.evolutionTitle')}
        </h2>
        {evolution.isPending && <Skeleton lines={2} />}
        {evolution.isError && <p className="text-sm text-danger">{errorOf(evolution.error)}</p>}
        {evolution.data && <EvolutionChart points={evolution.data.points} />}
      </section>
      <div role="tablist" aria-label={t('assessments.title')} className="mt-6 flex gap-2">
        {FILTERS.map((option) => (
          <button
            key={option}
            type="button"
            role="tab"
            aria-selected={filter === option}
            onClick={() => setFilter(option)}
            className={`min-h-11 rounded-card border px-3 text-sm font-medium ${
              filter === option
                ? 'border-primary bg-primary text-primary-fg'
                : 'border-border bg-surface-raised text-text'
            }`}
          >
            {filterLabel(option)}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {list.isPending && <Skeleton lines={4} />}
        {list.isError && (
          <p role="alert" className="text-sm text-danger">
            {errorOf(list.error)}
          </p>
        )}
        {list.data && items.length === 0 && (
          <EmptyState title={t('assessments.emptyTitle')} body={t('assessments.emptyBody')} />
        )}
        {items.map((assessment) => (
          <AssessmentCard key={assessment.id} assessment={assessment} onOpen={onOpen} />
        ))}
        {list.hasNextPage && (
          <Button
            variant="secondary"
            loading={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {t('assessments.loadMore')}
          </Button>
        )}
      </div>
    </>
  );
}
