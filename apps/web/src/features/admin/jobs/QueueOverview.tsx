import type { AdminQueueSummary } from '@personallife/contracts';
import { t } from '../../../i18n/index.ts';
import { formatDateTime } from '../../../utils/dates.ts';
import { JOB_STATES, JobStateBadge, kindLabel, stateLabel } from './JobStateBadge.tsx';

export interface QueueOverviewProps {
  queues: AdminQueueSummary[];
  /** Shows the tasks of one queue in the list. */
  onShowJobs: (queue: string) => void;
  /** Opens the "run now" dialog of a primary queue. Absent without `platform:jobs:manage`. */
  onRunNow?: ((queue: AdminQueueSummary) => void) | undefined;
}

/** The header row: the queue, the kind, one column for each state, the cron, and the end times. */
function QueueHeader() {
  return (
    <tr>
      <th scope="col" className="p-2">
        {t('adminConsole.jobsQueue')}
      </th>
      <th scope="col" className="p-2">
        {t('adminConsole.jobsKind')}
      </th>
      {JOB_STATES.map((state) => (
        <th key={state} scope="col" className="p-2 text-center">
          {stateLabel(state)}
        </th>
      ))}
      <th scope="col" className="p-2">
        {t('adminConsole.jobsCron')}
      </th>
      <th scope="col" className="p-2">
        {t('adminConsole.jobsLastCompleted')}
      </th>
      <th scope="col" className="p-2">
        {t('adminConsole.jobsLastFailed')}
      </th>
      <th scope="col" className="p-2">
        {t('adminConsole.actions')}
      </th>
    </tr>
  );
}

/**
 * The actions of one queue: "Ver tarefas", and "Rodar agora" for a primary queue. The queue name is in an
 * `sr-only` span after the visible text, so the accessible name starts with the visible text (P2-W5,
 * WCAG 2.5.3).
 */
function QueueActions({
  queue,
  onShowJobs,
  onRunNow,
}: { queue: AdminQueueSummary } & Omit<QueueOverviewProps, 'queues'>) {
  return (
    <div className="flex flex-wrap gap-1">
      <button
        type="button"
        onClick={() => onShowJobs(queue.name)}
        className="min-h-9 rounded-card px-2 font-semibold text-primary underline"
      >
        {t('adminConsole.jobsShowJobs')}{' '}
        <span className="sr-only">
          {t('adminConsole.jobsShowJobsQueue', { queue: queue.name })}
        </span>
      </button>
      {onRunNow && queue.kind === 'PRIMARY' && (
        <button
          type="button"
          onClick={() => onRunNow(queue)}
          className="min-h-9 rounded-card px-2 font-semibold text-primary underline"
        >
          {t('adminConsole.jobsRunNow')}{' '}
          <span className="sr-only">
            {t('adminConsole.jobsRunNowQueue', { queue: queue.name })}
          </span>
        </button>
      )}
    </div>
  );
}

/** One row of the queue table. */
function QueueRow(props: { queue: AdminQueueSummary } & Omit<QueueOverviewProps, 'queues'>) {
  const { queue } = props;
  return (
    <tr className="border-t border-border">
      <th scope="row" className="p-2 text-left font-mono text-xs font-normal">
        {queue.name}
      </th>
      <td className="p-2 whitespace-nowrap">{kindLabel(queue.kind)}</td>
      {JOB_STATES.map((state) => (
        <td key={state} className="p-2 text-center">
          <JobStateBadge state={state} count={queue.counts[state]} />
        </td>
      ))}
      <td className="p-2 font-mono text-xs whitespace-nowrap">{queue.cron ?? '—'}</td>
      <td className="p-2 whitespace-nowrap">
        {queue.lastCompletedAt
          ? formatDateTime(queue.lastCompletedAt)
          : t('adminConsole.jobsNever')}
      </td>
      <td className="p-2 whitespace-nowrap">
        {queue.lastFailedAt ? formatDateTime(queue.lastFailedAt) : t('adminConsole.jobsNever')}
      </td>
      <td className="p-2">
        <QueueActions {...props} />
      </td>
    </tr>
  );
}

/** The table of the queues: the counts in each state, the cron, and the last end times. */
export function QueueOverview({ queues, onShowJobs, onRunNow }: QueueOverviewProps) {
  return (
    <div className="overflow-x-auto rounded-card border border-border">
      <table className="w-full text-sm">
        <caption className="sr-only">{t('adminConsole.jobsQueuesTitle')}</caption>
        <thead className="bg-surface-sunken text-left text-text-muted">
          <QueueHeader />
        </thead>
        <tbody>
          {queues.map((queue) => (
            <QueueRow key={queue.name} queue={queue} onShowJobs={onShowJobs} onRunNow={onRunNow} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
