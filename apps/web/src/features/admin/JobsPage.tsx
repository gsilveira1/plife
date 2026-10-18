import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { AdminJob, AdminJobDetail, AdminQueueSummary } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { useAuth } from '../../app/hooks.ts';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { formatDateTime } from '../../utils/dates.ts';
import { LoadError } from './fields.tsx';
import { JOBS_KEY, jobsApi, type JobFilters } from './jobs/api.ts';
import { JobActionDialog, type ActionRequest } from './jobs/JobActionDialog.tsx';
import { JobDetailModal, type JobAction } from './jobs/JobDetailModal.tsx';
import { JobList } from './jobs/JobList.tsx';
import { runnerLabel } from './jobs/JobStateBadge.tsx';
import { QueueOverview } from './jobs/QueueOverview.tsx';

type Dialog =
  | { mode: 'detail'; queue: string; id: string }
  | { mode: 'action'; request: ActionRequest; back: { queue: string; id: string } | null }
  | null;

/**
 * The pg-boss panel of the admin console (section 16.3, `platform:jobs:read`). The overview of the queues,
 * the job list with filters, the detail with the redacted payload, and the actions with a reason and a
 * confirmation (`platform:jobs:manage`). The live region announces only the result of an action.
 */
export function JobsPage() {
  const container = getContainer();
  const api = jobsApi(container.http);
  const queryClient = useQueryClient();
  const canManage = useAuth((s) => s.can('platform:jobs:manage'));
  const [filters, setFilters] = useState<JobFilters>({});
  const [dialog, setDialog] = useState<Dialog>(null);
  const [result, setResult] = useState('');

  const overview = useQuery({ queryKey: [...JOBS_KEY, 'overview'], queryFn: () => api.overview() });
  const queues = overview.data?.queues ?? [];

  function openAction(action: JobAction, job: AdminJobDetail) {
    setDialog({
      mode: 'action',
      request: { kind: action, queue: job.queue, id: job.id },
      back: { queue: job.queue, id: job.id },
    });
  }

  function openRun(queue: AdminQueueSummary) {
    setDialog({ mode: 'action', request: { kind: 'run', jobType: queue.jobType }, back: null });
  }

  function closeAction(back: { queue: string; id: string } | null) {
    setDialog(back ? { mode: 'detail', ...back } : null);
  }

  function done(message: string, back: { queue: string; id: string } | null) {
    setResult(message);
    void queryClient.invalidateQueries({ queryKey: JOBS_KEY });
    closeAction(back);
  }

  return (
    <>
      <PageHeader
        title={t('adminConsole.jobsTitle')}
        subtitle={t('adminConsole.jobsSubtitle')}
        actions={
          <Button
            variant="secondary"
            loading={overview.isFetching}
            onClick={() => void queryClient.invalidateQueries({ queryKey: JOBS_KEY })}
          >
            {t('adminConsole.jobsRefresh')}
          </Button>
        }
      />
      <p
        role="status"
        aria-live="polite"
        aria-label={t('adminConsole.jobsResultLabel')}
        className="min-h-6 text-sm font-semibold text-text"
      >
        {result}
      </p>

      <section aria-labelledby="jobs-queues" className="mt-2 flex flex-col gap-3">
        <h2 id="jobs-queues" className="text-lg font-semibold">
          {t('adminConsole.jobsQueuesTitle')}
        </h2>
        {overview.isPending && <Skeleton lines={6} />}
        {overview.isError && (
          <LoadError
            message={
              isHttpError(overview.error, 'JOBS_DISABLED')
                ? t('adminConsole.jobsDisabled')
                : t('adminConsole.loadError')
            }
            onRetry={() => void overview.refetch()}
            retryLabel={t('common.retry')}
          />
        )}
        {overview.data && (
          <>
            <p className="text-sm text-text-muted">
              {t('adminConsole.jobsRunner', { state: runnerLabel(overview.data.runnerState) })}
              {' · '}
              {t('adminConsole.jobsGeneratedAt', {
                time: formatDateTime(overview.data.generatedAt),
              })}
            </p>
            <QueueOverview
              queues={queues}
              onShowJobs={(queue) => setFilters({ ...filters, queue })}
              onRunNow={canManage ? openRun : undefined}
            />
          </>
        )}
      </section>

      <section aria-labelledby="jobs-list" className="mt-6 flex flex-col gap-3">
        <h2 id="jobs-list" className="text-lg font-semibold">
          {t('adminConsole.jobsListTitle')}
        </h2>
        <JobList
          api={api}
          queueNames={queues.map((queue) => queue.name)}
          applied={filters}
          onApply={setFilters}
          onOpen={(job: AdminJob) => setDialog({ mode: 'detail', queue: job.queue, id: job.id })}
        />
      </section>

      {dialog?.mode === 'detail' && (
        <JobDetailModal
          api={api}
          queue={dialog.queue}
          id={dialog.id}
          canManage={canManage}
          onClose={() => setDialog(null)}
          onAction={openAction}
        />
      )}
      {dialog?.mode === 'action' && (
        <JobActionDialog
          api={api}
          telemetry={container.telemetry}
          request={dialog.request}
          onClose={() => closeAction(dialog.back)}
          onDone={(message) => done(message, dialog.back)}
        />
      )}
    </>
  );
}
