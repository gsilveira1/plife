import { useInfiniteQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { AdminJobState, ListAdminJobsQuery, type AdminJob } from '@personallife/contracts';
import { Button } from '../../../components/Button.tsx';
import { EmptyState } from '../../../components/EmptyState.tsx';
import { Input } from '../../../components/Input.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { useFocusFirstInvalid } from '../../../components/focus.ts';
import { t } from '../../../i18n/index.ts';
import type { FieldErrors } from '../../auth/validation.ts';
import { formatDateTime } from '../../../utils/dates.ts';
import { LoadError, Select } from '../fields.tsx';
import { JOBS_KEY, type JobFilters, type JobsApi } from './api.ts';
import { JOB_STATES, JobStateBadge, stateLabel } from './JobStateBadge.tsx';

export interface FilterDraft {
  queue: string;
  state: string;
  tenantId: string;
  from: string;
  to: string;
}

export const EMPTY_DRAFT: FilterDraft = { queue: '', state: '', tenantId: '', from: '', to: '' };

/** Converts a `datetime-local` value to an ISO string with offset; empty stays undefined. */
function toIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

/** Validates the filters with the contract; returns the query filters or pt-BR field errors. */
export function validateJobFilters(
  draft: FilterDraft,
): { ok: true; filters: JobFilters } | { ok: false; errors: FieldErrors } {
  const state = AdminJobState.safeParse(draft.state);
  const filters: JobFilters = {
    queue: draft.queue || undefined,
    state: state.success ? state.data : undefined,
    tenantId: draft.tenantId.trim() || undefined,
    from: toIso(draft.from),
    to: toIso(draft.to),
  };
  const parsed = ListAdminJobsQuery.safeParse({ ...filters, limit: 20 });
  if (parsed.success) return { ok: true, filters };
  const errors: FieldErrors = {};
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0] ?? '');
    errors[field] =
      field === 'tenantId'
        ? t('adminConsole.jobsInvalidTenant')
        : t('adminConsole.jobsInvalidDate');
  }
  return { ok: false, errors };
}

export interface JobListProps {
  api: JobsApi;
  queueNames: string[];
  applied: JobFilters;
  onApply: (filters: JobFilters) => void;
  onOpen: (job: AdminJob) => void;
}

/** The job list with the filters (queue, state, tenant, dates) and cursor paging. */
export function JobList({ api, queueNames, applied, onApply, onOpen }: JobListProps) {
  const [draft, setDraft] = useState<FilterDraft>({ ...EMPTY_DRAFT, queue: applied.queue ?? '' });
  const [errors, setErrors] = useState<FieldErrors>({});
  const formRef = useFocusFirstInvalid(errors);
  // The overview can set the queue filter ("Ver jobs"): the form then shows the applied queue. The state
  // changes during the render (the React pattern for a prop change), not in an effect.
  const [shownQueue, setShownQueue] = useState(applied.queue);
  if (applied.queue !== shownQueue) {
    setShownQueue(applied.queue);
    setDraft({ ...draft, queue: applied.queue ?? '' });
  }

  const rows = useInfiniteQuery({
    queryKey: [...JOBS_KEY, 'list', applied],
    queryFn: ({ pageParam }) => api.list({ ...applied, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateJobFilters(draft);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onApply(result.filters);
  }

  const items = rows.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      <form
        ref={formRef}
        onSubmit={apply}
        noValidate
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
      >
        <Select
          name="queue"
          label={t('adminConsole.jobsQueue')}
          emptyLabel={t('adminConsole.jobsAllQueues')}
          options={queueNames.map((name) => ({ value: name, label: name }))}
          value={draft.queue}
          onChange={(e) => setDraft({ ...draft, queue: e.target.value })}
        />
        <Select
          name="state"
          label={t('adminConsole.jobsState')}
          emptyLabel={t('adminConsole.jobsAllStates')}
          options={JOB_STATES.map((state) => ({ value: state, label: stateLabel(state) }))}
          value={draft.state}
          onChange={(e) => setDraft({ ...draft, state: e.target.value })}
        />
        <Input
          name="tenantId"
          label={t('adminConsole.jobsTenant')}
          value={draft.tenantId}
          onChange={(e) => setDraft({ ...draft, tenantId: e.target.value })}
          error={errors['tenantId']}
        />
        <Input
          name="from"
          type="datetime-local"
          label={t('adminConsole.jobsFrom')}
          value={draft.from}
          onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          error={errors['from']}
        />
        <Input
          name="to"
          type="datetime-local"
          label={t('adminConsole.jobsTo')}
          value={draft.to}
          onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          error={errors['to']}
        />
        <div className="flex items-end">
          <Button type="submit" variant="secondary" block>
            {t('adminConsole.jobsFilter')}
          </Button>
        </div>
      </form>
      <div className="mt-4">
        {rows.isPending && <Skeleton lines={6} />}
        {rows.isError && (
          <LoadError
            message={t('adminConsole.loadError')}
            onRetry={() => void rows.refetch()}
            retryLabel={t('common.retry')}
          />
        )}
        {rows.data && items.length === 0 && (
          <EmptyState title={t('adminConsole.jobsEmpty')} body={t('adminConsole.jobsEmptyBody')} />
        )}
        {items.length > 0 && (
          <div className="overflow-x-auto rounded-card border border-border">
            <table className="w-full text-sm">
              <caption className="sr-only">{t('adminConsole.jobsListTitle')}</caption>
              <thead className="bg-surface-sunken text-left text-text-muted">
                <tr>
                  <th scope="col" className="p-2">
                    {t('adminConsole.jobsCreatedOn')}
                  </th>
                  <th scope="col" className="p-2">
                    {t('adminConsole.jobsQueue')}
                  </th>
                  <th scope="col" className="p-2">
                    {t('adminConsole.jobsState')}
                  </th>
                  <th scope="col" className="p-2">
                    {t('adminConsole.jobsTenant')}
                  </th>
                  <th scope="col" className="p-2">
                    {t('adminConsole.jobsAttempts')}
                  </th>
                  <th scope="col" className="p-2">
                    {t('adminConsole.jobsCompletedOn')}
                  </th>
                  <th scope="col" className="p-2">
                    {t('adminConsole.actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((job) => (
                  <tr key={`${job.queue}/${job.id}`} className="border-t border-border">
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
                        aria-label={t('adminConsole.jobsDetailOf', { id: job.id })}
                        className="min-h-9 rounded-card px-2 font-semibold text-primary underline"
                      >
                        {t('adminConsole.details')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.hasNextPage && (
          <div className="mt-3">
            <Button
              variant="secondary"
              loading={rows.isFetchingNextPage}
              onClick={() => void rows.fetchNextPage()}
            >
              {t('adminConsole.loadMore')}
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
