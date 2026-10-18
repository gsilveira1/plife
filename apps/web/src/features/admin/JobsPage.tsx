import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';
import type {
  AdminJob,
  AdminJobDetail,
  AdminJobsOverview,
  AdminQueueSummary,
} from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { useAuth } from '../../app/hooks.ts';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import type { Telemetry } from '../../services/telemetry.ts';
import { formatDateTime } from '../../utils/dates.ts';
import { LoadError } from './fields.tsx';
import { JOBS_KEY, jobsApi, type JobFilters, type JobsApi } from './jobs/api.ts';
import { JobActionDialog, type ActionRequest } from './jobs/JobActionDialog.tsx';
import { JobDetailModal, type JobAction } from './jobs/JobDetailModal.tsx';
import { JobList } from './jobs/JobList.tsx';
import { runnerLabel } from './jobs/JobStateBadge.tsx';
import { QueueOverview } from './jobs/QueueOverview.tsx';

type Dialog =
  | { mode: 'detail'; queue: string; id: string }
  | { mode: 'action'; request: ActionRequest; back: Back }
  | null;

type Back = { queue: string; id: string } | null;

/** The open dialog (detail or action) and the result text of the live region. */
function useJobDialogs(onChanged: () => void) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const [result, setResult] = useState('');

  function openDetail(job: AdminJob) {
    setDialog({ mode: 'detail', queue: job.queue, id: job.id });
  }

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

  function closeAction(back: Back) {
    setDialog(back ? { mode: 'detail', ...back } : null);
  }

  function done(message: string, back: Back) {
    setResult(message);
    onChanged();
    closeAction(back);
  }

  const close = () => setDialog(null);
  return { dialog, result, openDetail, openAction, openRun, closeAction, done, close };
}

interface JobsHeaderProps {
  refreshing: boolean;
  onRefresh: () => void;
  /** The result text of the last action. The polite live region announces it. */
  result: string;
}

/** The title, the refresh button, and the live region of the results. */
function JobsHeader({ refreshing, onRefresh, result }: JobsHeaderProps) {
  return (
    <>
      <PageHeader
        title={t('adminConsole.jobsTitle')}
        subtitle={t('adminConsole.jobsSubtitle')}
        actions={
          <Button variant="secondary" loading={refreshing} onClick={onRefresh}>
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
    </>
  );
}

interface QueuesSectionProps {
  overview: UseQueryResult<AdminJobsOverview>;
  onShowJobs: (queue: string) => void;
  onRunNow: ((queue: AdminQueueSummary) => void) | undefined;
}

/** The overview of the queues: the runner state, the time of the counts, and one row for each queue. */
function QueuesSection({ overview, onShowJobs, onRunNow }: QueuesSectionProps) {
  return (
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
            queues={overview.data.queues}
            onShowJobs={onShowJobs}
            onRunNow={onRunNow}
          />
        </>
      )}
    </section>
  );
}

interface JobDialogsProps {
  api: JobsApi;
  telemetry: Telemetry;
  canManage: boolean;
  dialogs: ReturnType<typeof useJobDialogs>;
}

/** The detail modal or the action dialog, when one is open. */
function JobDialogs({ api, telemetry, canManage, dialogs }: JobDialogsProps) {
  const { dialog, close, openAction, closeAction, done } = dialogs;
  if (dialog?.mode === 'detail') {
    return (
      <JobDetailModal
        api={api}
        queue={dialog.queue}
        id={dialog.id}
        canManage={canManage}
        onClose={close}
        onAction={openAction}
      />
    );
  }
  if (dialog?.mode === 'action') {
    return (
      <JobActionDialog
        api={api}
        telemetry={telemetry}
        request={dialog.request}
        onClose={() => closeAction(dialog.back)}
        onDone={(message) => done(message, dialog.back)}
      />
    );
  }
  return null;
}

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
  const refresh = () => void queryClient.invalidateQueries({ queryKey: JOBS_KEY });
  const dialogs = useJobDialogs(refresh);

  const overview = useQuery({ queryKey: [...JOBS_KEY, 'overview'], queryFn: () => api.overview() });
  const queues = overview.data?.queues ?? [];

  return (
    <>
      <JobsHeader refreshing={overview.isFetching} onRefresh={refresh} result={dialogs.result} />
      <QueuesSection
        overview={overview}
        onShowJobs={(queue) => setFilters({ ...filters, queue })}
        onRunNow={canManage ? dialogs.openRun : undefined}
      />
      <section aria-labelledby="jobs-list" className="mt-6 flex flex-col gap-3">
        <h2 id="jobs-list" className="text-lg font-semibold">
          {t('adminConsole.jobsListTitle')}
        </h2>
        <JobList
          api={api}
          queueNames={queues.map((queue) => queue.name)}
          applied={filters}
          onApply={setFilters}
          onOpen={dialogs.openDetail}
        />
      </section>
      <JobDialogs
        api={api}
        telemetry={container.telemetry}
        canManage={canManage}
        dialogs={dialogs}
      />
    </>
  );
}
