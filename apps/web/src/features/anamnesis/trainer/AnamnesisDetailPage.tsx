import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/Button.tsx';
import { EmptyState } from '../../../components/EmptyState.tsx';
import { PageHeader } from '../../../components/PageHeader.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { t, tError } from '../../../i18n/index.ts';
import type { Container } from '../../../services/container.ts';
import { isHttpError } from '../../../services/http.ts';
import { AnswerSummary } from '../AnswerSummary.tsx';
import { anamnesesPath, anamnesisQueryKey, fetchAnamnesis } from '../api.ts';
import { formatDateTime } from '../../../utils/dates.ts';
import { StatusBadge } from './StatusBadge.tsx';

export interface AnamnesisDetailPageProps {
  container: Container;
  anamnesisId: string;
}

/** `/anamneses/$anamnesisId`: read-only answers grouped by section, with the RN38 banner. Each load is audited by the API. */
export function AnamnesisDetailPage({ container, anamnesisId }: AnamnesisDetailPageProps) {
  const detail = useQuery({
    queryKey: anamnesisQueryKey(anamnesisId),
    queryFn: () => fetchAnamnesis(container.http, anamnesisId),
    // Every read writes an audit row on the API: do not refetch on focus.
    refetchOnWindowFocus: false,
    staleTime: 5 * 60_000,
  });
  const data = detail.data;
  return (
    <>
      <PageHeader
        title={t('anamnesis.detailTitle')}
        subtitle={
          data
            ? t('anamnesis.modalityLabel', {
                modality: t(`anamnesis.modality${data.modalityAtRequest}`),
              })
            : undefined
        }
        leading={
          data && (
            <Link
              to={anamnesesPath(data.clientId)}
              className="inline-flex min-h-11 items-center text-sm text-primary underline"
            >
              {t('anamnesis.backToList')}
            </Link>
          )
        }
      />
      {detail.isPending && <Skeleton lines={6} />}
      {detail.isError && (
        <EmptyState
          title={isHttpError(detail.error) ? tError(detail.error.code) : t('common.networkError')}
          action={
            <Button variant="secondary" onClick={() => void detail.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      )}
      {data && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 text-sm text-text-muted">
            <StatusBadge status={data.status} />
            <span>{t('anamnesis.requestedAt', { date: formatDateTime(data.requestedAt) })}</span>
            {data.submittedAt && (
              <span>{t('anamnesis.submittedAt', { date: formatDateTime(data.submittedAt) })}</span>
            )}
            <span>{t('anamnesis.templateLabel', { version: data.templateVersion })}</span>
          </div>
          {data.medicalClearanceAlert && (
            <section
              role="alert"
              className="rounded-card border-l-4 border-danger bg-danger-soft p-4 text-danger-soft-fg"
            >
              <h2 className="font-semibold">{t('anamnesis.medicalAlertTitle')}</h2>
              <p className="text-sm">{t('anamnesis.medicalAlertBody')}</p>
            </section>
          )}
          {data.status === 'PENDING' && <EmptyState title={t('anamnesis.detailPending')} />}
          {data.status === 'EXPIRED' && <EmptyState title={t('anamnesis.detailExpired')} />}
          {data.answers && (
            <AnswerSummary
              schema={data.schema}
              modality={data.modalityAtRequest}
              answers={data.answers}
            />
          )}
        </div>
      )}
    </>
  );
}
