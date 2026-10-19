import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type {
  AdminJob,
  AdminJobDetail,
  AdminJobsOverview,
  AdminQueueSummary,
} from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { focusProgrammatically } from '../../components/focus.ts';
import { Skeleton } from '../../components/Skeleton.tsx';
import { useAuth } from '../../app/hooks.ts';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import type { Telemetry } from '../../services/telemetry.ts';
import { formatDateTime } from '../../utils/dates.ts';
import { LoadError } from './fields.tsx';
import { JOBS_KEY, jobsApi, type JobFilters, type JobsApi } from './jobs/api.ts';
import { JobActionDialog, type ActionRequest, type ActionResult } from './jobs/JobActionDialog.tsx';
import { JobDetailModal, type JobAction } from './jobs/JobDetailModal.tsx';
import { JobList } from './jobs/JobList.tsx';
import { runnerLabel } from './jobs/JobStateBadge.tsx';
import { QueueOverview } from './jobs/QueueOverview.tsx';

type Dialog =
  | { mode: 'detail'; queue: string; id: string }
  | { mode: 'action'; request: ActionRequest; back: Back }
  | null;

type Back = { queue: string; id: string } | null;

/**
 * The opener of the dialogs (P2-W4). The page replaces one dialog with the next one, so a dialog that
 * closes cannot give the focus back itself. When the last dialog closes, the focus goes back to the
 * button that opened the first one, or to the heading of the list when that button is gone.
 */
function useDialogOpener(fallback: RefObject<HTMLElement | null>) {
  const opener = useRef<HTMLElement | null>(null);
  const [restore, setRestore] = useState(0);

  useEffect(() => {
    if (restore === 0) return;
    const target = opener.current;
    opener.current = null;
    if (!(target?.isConnected && focusProgrammatically(target))) {
      focusProgrammatically(fallback.current);
    }
  }, [restore, fallback]);

  return {
    /** Keeps the focused element (the button that opens the first dialog). */
    remember() {
      if (!opener.current && document.activeElement instanceof HTMLElement) {
        opener.current = document.activeElement;
      }
    },
    /** Gives the focus back after the render that removes the last dialog. */
    restore: () => setRestore((count) => count + 1),
  };
}

/** The open dialog (detail or action) and the result of the live region. */
function useJobDialogs(onChanged: () => void, fallback: RefObject<HTMLElement | null>) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const opener = useDialogOpener(fallback);

  function show(next: Dialog) {
    if (next === null) opener.restore();
    else opener.remember();
    setDialog(next);
  }

  function openDetail(job: AdminJob) {
    show({ mode: 'detail', queue: job.queue, id: job.id });
  }

  function openAction(action: JobAction, job: AdminJobDetail) {
    show({
      mode: 'action',
      request: { kind: action, queue: job.queue, id: job.id },
      back: { queue: job.queue, id: job.id },
    });
  }

  function openRun(queue: AdminQueueSummary) {
    show({ mode: 'action', request: { kind: 'run', jobType: queue.jobType }, back: null });
  }

  function closeAction(back: Back) {
    show(back ? { mode: 'detail', ...back } : null);
  }

  /** P2-W14: an empty region before each result, so that an equal text is a new announcement. */
  function start() {
    setResult(null);
  }

  function done(next: ActionResult, back: Back) {
    setResult(next);
    onChanged();
    closeAction(back);
  }

  const close = () => show(null);
  return { dialog, result, openDetail, openAction, openRun, closeAction, start, done, close };
}

interface JobsHeaderProps {
  refreshing: boolean;
  onRefresh: () => void;
  /** The result of the last action. The polite live region announces its short text. */
  result: ActionResult | null;
}

/** The title, the refresh button, the live region of the results, and the ids of the last result. */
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
        {result?.message ?? ''}
      </p>
      {result && <p className="font-mono text-xs break-all text-text-muted">{result.ids}</p>}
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
  const { dialog, close, openAction, closeAction, start, done } = dialogs;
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
        onStart={start}
        onDone={(result) => done(result, dialog.back)}
      />
    );
  }
  return null;
}

/**
 * The pg-boss panel of the admin console (section 16.3, `platform:jobs:read`). The overview of the queues,
 * the job list with filters, the detail with the redacted payload, and the actions with a reason and a
 * confirmation (`platform:jobs:manage`). The live region announces only the short result of an action;
 * the ids of the result show below it. When the dialogs close, the focus goes back to their opener.
 */
export function JobsPage() {
  const container = getContainer();
  const api = jobsApi(container.http);
  const queryClient = useQueryClient();
  const canManage = useAuth((s) => s.can('platform:jobs:manage'));
  const [filters, setFilters] = useState<JobFilters>({});
  const listHeading = useRef<HTMLHeadingElement>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: JOBS_KEY });
  const dialogs = useJobDialogs(refresh, listHeading);

  /** "Ver tarefas" of a queue: the list shows the queue, and the focus moves to the list (P2-W15). */
  function showJobs(queue: string) {
    setFilters({ ...filters, queue });
    focusProgrammatically(listHeading.current);
  }

  const overview = useQuery({ queryKey: [...JOBS_KEY, 'overview'], queryFn: () => api.overview() });
  const queues = overview.data?.queues ?? [];

  return (
    <>
      <JobsHeader refreshing={overview.isFetching} onRefresh={refresh} result={dialogs.result} />
      <QueuesSection
        overview={overview}
        onShowJobs={showJobs}
        onRunNow={canManage ? dialogs.openRun : undefined}
      />
      <section aria-labelledby="jobs-list" className="mt-6 flex flex-col gap-3">
        <h2 id="jobs-list" ref={listHeading} tabIndex={-1} className="text-lg font-semibold">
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
