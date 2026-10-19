import { useInfiniteQuery } from '@tanstack/react-query';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { AdminJobState, ListAdminJobsQuery, type AdminJob } from '@personallife/contracts';
import { Button } from '../../../components/Button.tsx';
import { EmptyState } from '../../../components/EmptyState.tsx';
import { Input } from '../../../components/Input.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { useFocusFirstInvalid } from '../../../components/focus.ts';
import { t } from '../../../i18n/index.ts';
import type { FieldErrors } from '../../auth/validation.ts';
import { LoadError, Select } from '../fields.tsx';
import { JOBS_KEY, type JobFilters, type JobsApi } from './api.ts';
import { JOB_STATES, stateLabel } from './JobStateBadge.tsx';
import { JobTable } from './JobTable.tsx';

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

/**
 * The draft of the filter form. The overview can set the queue filter ("Ver jobs"): the form then
 * shows the applied queue. The state changes during the render (the React pattern for a prop
 * change), not in an effect.
 */
function useFilterDraft(applied: JobFilters, onApply: (filters: JobFilters) => void) {
  const [draft, setDraft] = useState<FilterDraft>({ ...EMPTY_DRAFT, queue: applied.queue ?? '' });
  const [errors, setErrors] = useState<FieldErrors>({});
  const formRef = useFocusFirstInvalid(errors);
  const [shownQueue, setShownQueue] = useState(applied.queue);
  if (applied.queue !== shownQueue) {
    setShownQueue(applied.queue);
    setDraft({ ...draft, queue: applied.queue ?? '' });
  }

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
  /** The `name`, `value`, and `onChange` props of the field of `name`. */
  const bind = (name: keyof FilterDraft) => ({
    name,
    value: draft[name],
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setDraft({ ...draft, [name]: e.target.value }),
  });
  return { bind, errors, formRef, apply };
}

interface JobFilterFormProps {
  queueNames: string[];
  filter: ReturnType<typeof useFilterDraft>;
}

/** The filters of the list: queue, state, tenant, and the two dates. */
function JobFilterForm({ queueNames, filter }: JobFilterFormProps) {
  const { bind, errors, formRef, apply } = filter;
  return (
    <form
      ref={formRef}
      onSubmit={apply}
      noValidate
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
    >
      <Select
        {...bind('queue')}
        label={t('adminConsole.jobsQueue')}
        emptyLabel={t('adminConsole.jobsAllQueues')}
        options={queueNames.map((name) => ({ value: name, label: name }))}
      />
      <Select
        {...bind('state')}
        label={t('adminConsole.jobsState')}
        emptyLabel={t('adminConsole.jobsAllStates')}
        options={JOB_STATES.map((state) => ({ value: state, label: stateLabel(state) }))}
      />
      <Input
        {...bind('tenantId')}
        label={t('adminConsole.jobsTenant')}
        error={errors['tenantId']}
      />
      <Input
        {...bind('from')}
        type="datetime-local"
        label={t('adminConsole.jobsFrom')}
        hint={t('adminConsole.jobsFromHint')}
        error={errors['from']}
      />
      <Input
        {...bind('to')}
        type="datetime-local"
        label={t('adminConsole.jobsTo')}
        error={errors['to']}
      />
      <div className="flex items-end">
        <Button type="submit" variant="secondary" block>
          {t('adminConsole.jobsFilter')}
        </Button>
      </div>
    </form>
  );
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
  const filter = useFilterDraft(applied, onApply);
  const rows = useInfiniteQuery({
    queryKey: [...JOBS_KEY, 'list', applied],
    queryFn: ({ pageParam }) => api.list({ ...applied, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

  const items = rows.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      <JobFilterForm queueNames={queueNames} filter={filter} />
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
        {items.length > 0 && <JobTable items={items} onOpen={onOpen} />}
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
