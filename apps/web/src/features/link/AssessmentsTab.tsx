import { useQuery } from '@tanstack/react-query';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { assessmentKeys, fetchLinkAssessments, fetchLinkEvolution } from '../assessments/api.ts';
import { AssessmentCard } from '../assessments/AssessmentCard.tsx';
import { PostureDetail, SkinfoldDetail } from '../assessments/AssessmentDetailPage.tsx';
import { EvolutionChart } from '../assessments/EvolutionChart.tsx';

export interface AssessmentsTabProps {
  container: Container;
}

/** "Avaliações" tab of the client page (RN35): the released assessments and the evolution chart. */
export function AssessmentsTab({ container }: AssessmentsTabProps) {
  const list = useQuery({
    queryKey: assessmentKeys.link,
    queryFn: () => fetchLinkAssessments(container.http),
  });
  const evolution = useQuery({
    queryKey: assessmentKeys.linkEvolution,
    queryFn: () => fetchLinkEvolution(container.http),
  });
  const errorOf = (error: unknown) =>
    isHttpError(error) ? tError(error.code) : t('common.networkError');

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold text-text">{t('assessments.client.title')}</h1>
        <p className="text-sm text-text-muted">{t('assessments.client.body')}</p>
      </div>
      {evolution.data && evolution.data.points.length >= 2 && (
        <section className="rounded-card border border-border bg-surface-raised p-4">
          <h2 className="text-lg font-semibold text-text">{t('assessments.evolutionTitle')}</h2>
          <EvolutionChart points={evolution.data.points} />
        </section>
      )}
      {list.isPending && <Skeleton lines={4} />}
      {list.isError && (
        <p role="alert" className="text-sm text-danger">
          {errorOf(list.error)}
        </p>
      )}
      {list.data && list.data.assessments.length === 0 && (
        <EmptyState title={t('assessments.client.empty')} />
      )}
      {list.data?.assessments.map((assessment) => (
        <details key={assessment.id} className="group">
          <summary className="list-none cursor-pointer">
            <AssessmentCard assessment={assessment} />
          </summary>
          <div className="mt-2 pl-2">
            {assessment.type === 'SKINFOLD' ? (
              <SkinfoldDetail assessment={assessment} />
            ) : (
              <PostureDetail assessment={assessment} />
            )}
          </div>
        </details>
      ))}
    </div>
  );
}
