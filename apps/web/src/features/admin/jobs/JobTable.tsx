import type { AdminJob } from '@personallife/contracts';
import { t, type TranslationKey } from '../../../i18n/index.ts';
import { formatDateTime } from '../../../utils/dates.ts';
import { JobStateBadge } from './JobStateBadge.tsx';

/** The column headers of the job table, in display order. */
const COLUMNS: readonly TranslationKey[] = [
  'adminConsole.jobsCreatedOn',
  'adminConsole.jobsQueue',
  'adminConsole.jobsState',
  'adminConsole.jobsTenant',
  'adminConsole.jobsAttempts',
  'adminConsole.jobsCompletedOn',
  'adminConsole.actions',
];

/** One row of the job table. "Detalhes" opens the job detail. */
function JobRow({ job, onOpen }: { job: AdminJob; onOpen: (job: AdminJob) => void }) {
  return (
    <tr className="border-t border-border">
      <td className="p-2 whitespace-nowrap">{formatDateTime(job.createdOn)}</td>
      <td className="p-2 font-mono text-xs">{job.queue}</td>
      <td className="p-2">
        <JobStateBadge state={job.state} />
      </td>
      <td className="p-2 font-mono text-xs">{job.tenantId ?? '—'}</td>
      <td className="p-2 whitespace-nowrap">
        {t('adminConsole.jobsAttemptsValue', {
          count: job.retryCount,
          limit: job.retryLimit,
        })}
      </td>
      <td className="p-2 whitespace-nowrap">
        {job.completedOn ? formatDateTime(job.completedOn) : '—'}
      </td>
      <td className="p-2">
        <button
          type="button"
          onClick={() => onOpen(job)}
          className="min-h-9 rounded-card px-2 font-semibold text-primary underline"
        >
          {t('adminConsole.details')}{' '}
          <span className="sr-only">{t('adminConsole.jobsDetailOfTask', { id: job.id })}</span>
        </button>
      </td>
    </tr>
  );
}

export interface JobTableProps {
  items: AdminJob[];
  onOpen: (job: AdminJob) => void;
}

/** The table of the jobs of the list (one row for each job). */
export function JobTable({ items, onOpen }: JobTableProps) {
  return (
    <div className="overflow-x-auto rounded-card border border-border">
      <table className="w-full text-sm">
        <caption className="sr-only">{t('adminConsole.jobsListTitle')}</caption>
        <thead className="bg-surface-sunken text-left text-text-muted">
          <tr>
            {COLUMNS.map((column) => (
              <th key={column} scope="col" className="p-2">
                {t(column)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((job) => (
            <JobRow key={`${job.queue}/${job.id}`} job={job} onOpen={onOpen} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
