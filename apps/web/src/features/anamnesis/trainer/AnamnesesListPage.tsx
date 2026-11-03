import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { Anamnesis } from '@personallife/contracts';
import { Button } from '../../../components/Button.tsx';
import { EmptyState } from '../../../components/EmptyState.tsx';
import { PageHeader } from '../../../components/PageHeader.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { t, tError } from '../../../i18n/index.ts';
import type { Container } from '../../../services/container.ts';
import { isHttpError } from '../../../services/http.ts';
import { anamnesesQueryKey, anamnesisPath, fetchAnamneses, requestAnamnesis } from '../api.ts';
import { formatDateTime } from '../../../utils/dates.ts';
import { formatRemaining } from '../format.ts';
import { RequestLinkModal } from './RequestLinkModal.tsx';
import { MedicalAlertTag, StatusBadge } from './StatusBadge.tsx';

export interface AnamnesesListPageProps {
  container: Container;
  clientId: string;
  now?: () => number;
}

function useClock(now: () => number, intervalMs: number): number {
  const [value, setValue] = useState(now);
  useEffect(() => {
    const timer = setInterval(() => setValue(now()), intervalMs);
    return () => clearInterval(timer);
  }, [now, intervalMs]);
  return value;
}

/** `/clients/$clientId/anamneses`: the requests of a client, the link shown once, and the reopen action. */
export function AnamnesesListPage({
  container,
  clientId,
  now = () => Date.now(),
}: AnamnesesListPageProps) {
  const queryClient = useQueryClient();
  const nowMs = useClock(now, 60_000);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const list = useQuery({
    queryKey: anamnesesQueryKey(clientId),
    queryFn: () => fetchAnamneses(container.http, clientId),
  });
  const request = useMutation({
    mutationFn: () => requestAnamnesis(container.http, clientId),
    onSuccess: async (created) => {
      setLinkUrl(created.link.url);
      container.telemetry.trackEvent('anamnesis.request');
      await queryClient.invalidateQueries({ queryKey: anamnesesQueryKey(clientId) });
    },
    onError: (error) => {
      const message = isHttpError(error) ? tError(error.code) : t('common.networkError');
      container.uiStore.getState().pushToast(message, 'error');
      if (!isHttpError(error) || error.status >= 500)
        container.telemetry.trackError(error, { component: 'AnamnesesListPage.request' });
    },
  });

  return (
    <>
      <PageHeader
        title={t('anamnesis.listTitle')}
        subtitle={t('anamnesis.listSubtitle')}
        leading={
          <Link to={`/clients/${clientId}`} className="text-sm text-primary underline">
            {t('anamnesis.backToClient')}
          </Link>
        }
        actions={
          <Button
            onClick={() => request.mutate()}
            loading={request.isPending}
            loadingLabel={t('anamnesis.requestLoading')}
          >
            {t('anamnesis.requestAction')}
          </Button>
        }
      />
      {list.isPending && <Skeleton lines={4} />}
      {list.isError && (
        <EmptyState
          title={isHttpError(list.error) ? tError(list.error.code) : t('common.networkError')}
          action={
            <Button variant="secondary" onClick={() => void list.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      )}
      {list.data && list.data.items.length === 0 && (
        <EmptyState icon="📋" title={t('anamnesis.emptyTitle')} body={t('anamnesis.emptyBody')} />
      )}
      {list.data && list.data.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {list.data.items.map((item) => (
            <li key={item.id}>
              <AnamnesisRow
                item={item}
                nowMs={nowMs}
                onReopen={() => request.mutate()}
                reopening={request.isPending}
              />
            </li>
          ))}
        </ul>
      )}
      <RequestLinkModal
        container={container}
        url={linkUrl}
        clientId={clientId}
        onClose={() => setLinkUrl(null)}
      />
    </>
  );
}

function AnamnesisRow({
  item,
  nowMs,
  onReopen,
  reopening,
}: {
  item: Anamnesis;
  nowMs: number;
  onReopen: () => void;
  reopening: boolean;
}) {
  const remaining = item.status === 'PENDING' ? formatRemaining(item.expiresAt, nowMs) : '';
  return (
    <article className="flex flex-col gap-2 rounded-card border border-border bg-surface-raised p-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={item.status} />
        {item.medicalClearanceAlert && <MedicalAlertTag />}
        <span className="text-xs text-text-muted">
          {t('anamnesis.templateLabel', { version: item.templateVersion })}
        </span>
      </div>
      <p className="text-sm text-text">
        {t('anamnesis.requestedAt', { date: formatDateTime(item.requestedAt) })}
      </p>
      {item.status === 'PENDING' && remaining && (
        <p className="text-sm text-text-muted">{t('anamnesis.expiresIn', { time: remaining })}</p>
      )}
      {item.status === 'SUBMITTED' && item.submittedAt && (
        <p className="text-sm text-text-muted">
          {t('anamnesis.submittedAt', { date: formatDateTime(item.submittedAt) })}
        </p>
      )}
      {item.status === 'EXPIRED' && (
        <p className="text-sm text-text-muted">
          {t('anamnesis.expiredAt', { date: formatDateTime(item.expiresAt) })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {item.status === 'SUBMITTED' && (
          <Link
            to={anamnesisPath(item.id)}
            className="inline-flex min-h-11 items-center rounded-card bg-primary-soft px-4 text-sm font-semibold text-primary-soft-fg"
          >
            {t('anamnesis.viewAnswers')}
          </Link>
        )}
        {item.status !== 'SUBMITTED' && (
          <Button
            variant="secondary"
            onClick={onReopen}
            disabled={reopening}
            title={t('anamnesis.reopenHint')}
          >
            {t('anamnesis.reopenAction')}
          </Button>
        )}
      </div>
    </article>
  );
}
