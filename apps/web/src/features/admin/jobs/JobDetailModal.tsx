import { useQuery } from '@tanstack/react-query';
import { ADMIN_JOB_PAYLOAD_MAX_BYTES, type AdminJobDetail } from '@personallife/contracts';
import { Button } from '../../../components/Button.tsx';
import { Modal } from '../../../components/Modal.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { t } from '../../../i18n/index.ts';
import { formatDateTime } from '../../../utils/dates.ts';
import { LoadError } from '../fields.tsx';
import { JOBS_KEY, type JobsApi } from './api.ts';
import { JobStateBadge } from './JobStateBadge.tsx';

export type JobAction = 'retry' | 'cancel';

/**
 * The states that allow an action. The API checks them again (409 `JOB_STATE_CONFLICT`). An active job
 * has no cancel: its handler does not stop (wave C decision).
 */
export const ACTION_STATES: Record<JobAction, readonly AdminJobDetail['state'][]> = {
  retry: ['failed'],
  cancel: ['created', 'retry'],
};

/** The payload as formatted JSON. A cut payload is a string: it shows as is. */
export function formatPayload(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

function Payload({ label, value }: { label: string; value: unknown }) {
  const text = formatPayload(value);
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-sm font-semibold text-text">{label}</h3>
      {text === null ? (
        <p className="text-sm text-text-muted">{t('adminConsole.jobsNoValue')}</p>
      ) : (
        <pre className="rounded-card border border-border bg-surface-sunken p-2 font-mono text-xs whitespace-pre-wrap break-all">
          {text}
        </pre>
      )}
    </section>
  );
}

function Mark({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-card bg-warning p-2 text-sm text-warning-fg">
      <p className="font-semibold">{title}</p>
      <p>{body}</p>
    </div>
  );
}

/** The metadata of the job: the ids, the state, the attempts, and the times. */
function JobMeta({ job }: { job: AdminJobDetail }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      <dt className="text-text-muted">{t('adminConsole.jobsId')}</dt>
      <dd className="font-mono text-xs break-all">{job.id}</dd>
      <dt className="text-text-muted">{t('adminConsole.jobsState')}</dt>
      <dd>
        <JobStateBadge state={job.state} />
      </dd>
      <dt className="text-text-muted">{t('adminConsole.jobsTenant')}</dt>
      <dd className="font-mono text-xs break-all">{job.tenantId ?? '—'}</dd>
      <dt className="text-text-muted">{t('adminConsole.jobsSingletonKey')}</dt>
      <dd className="font-mono text-xs break-all">{job.singletonKey ?? '—'}</dd>
      <dt className="text-text-muted">{t('adminConsole.jobsAttempts')}</dt>
      <dd>
        {t('adminConsole.jobsAttemptsValue', {
          count: job.retryCount,
          limit: job.retryLimit,
        })}
      </dd>
      <dt className="text-text-muted">{t('adminConsole.jobsCreatedOn')}</dt>
      <dd>{formatDateTime(job.createdOn)}</dd>
      <dt className="text-text-muted">{t('adminConsole.jobsStartedOn')}</dt>
      <dd>{job.startedOn ? formatDateTime(job.startedOn) : '—'}</dd>
      <dt className="text-text-muted">{t('adminConsole.jobsCompletedOn')}</dt>
      <dd>{job.completedOn ? formatDateTime(job.completedOn) : '—'}</dd>
    </dl>
  );
}

/** The metadata, the marks of a redacted or cut payload, the payload, and the output. */
function JobBody({ job }: { job: AdminJobDetail }) {
  return (
    <div className="flex flex-col gap-3">
      <JobMeta job={job} />
      {job.redacted && (
        <Mark title={t('adminConsole.jobsRedacted')} body={t('adminConsole.jobsRedactedBody')} />
      )}
      {job.truncated && (
        <Mark
          title={t('adminConsole.jobsTruncated')}
          body={t('adminConsole.jobsTruncatedBody', {
            size: ADMIN_JOB_PAYLOAD_MAX_BYTES / 1024,
          })}
        />
      )}
      <Payload label={t('adminConsole.jobsData')} value={job.data} />
      <Payload label={t('adminConsole.jobsOutput')} value={job.output} />
    </div>
  );
}

export interface JobDetailModalProps {
  api: JobsApi;
  queue: string;
  id: string;
  canManage: boolean;
  onClose: () => void;
  onAction: (action: JobAction, job: AdminJobDetail) => void;
}

/** The detail of one job: the metadata, the payload and the output, the marks, and the actions. */
export function JobDetailModal({
  api,
  queue,
  id,
  canManage,
  onClose,
  onAction,
}: JobDetailModalProps) {
  const detail = useQuery({
    queryKey: [...JOBS_KEY, 'detail', queue, id],
    queryFn: () => api.detail(queue, id),
  });
  const job = detail.data;
  const can = (action: JobAction) =>
    canManage && job !== undefined && ACTION_STATES[action].includes(job.state);

  return (
    <Modal
      open
      title={t('adminConsole.jobsDetailTitle', { queue })}
      onClose={onClose}
      footer={
        job && (can('retry') || can('cancel')) ? (
          <>
            {can('cancel') && (
              <Button variant="danger" onClick={() => onAction('cancel', job)}>
                {t('adminConsole.jobsCancel')}
              </Button>
            )}
            {can('retry') && (
              <Button onClick={() => onAction('retry', job)}>{t('adminConsole.jobsRetry')}</Button>
            )}
          </>
        ) : undefined
      }
    >
      {detail.isPending && <Skeleton lines={6} />}
      {detail.isError && (
        <LoadError
          message={t('adminConsole.loadError')}
          onRetry={() => void detail.refetch()}
          retryLabel={t('common.retry')}
        />
      )}
      {job && <JobBody job={job} />}
    </Modal>
  );
}
