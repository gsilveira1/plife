import { useInfiniteQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ListAuditQuery } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Input } from '../../components/Input.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import type { FieldErrors } from '../auth/validation.ts';
import { formatDateTime } from '../../utils/dates.ts';
import { adminApi } from './api.ts';
import { LoadError } from './fields.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';

interface Filters {
  tenantId: string;
  action: string;
  from: string;
  to: string;
}

const EMPTY: Filters = { tenantId: '', action: '', from: '', to: '' };

/** Converts a `datetime-local` value to an ISO string with offset; empty stays undefined. */
function toIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

export function validateFilters(
  filters: Filters,
): { ok: true; params: Record<string, string | undefined> } | { ok: false; errors: FieldErrors } {
  const params = {
    tenantId: filters.tenantId.trim() || undefined,
    action: filters.action.trim() || undefined,
    from: toIso(filters.from),
    to: toIso(filters.to),
  };
  const parsed = ListAuditQuery.safeParse({ ...params, limit: 20 });
  if (parsed.success) return { ok: true, params };
  const errors: FieldErrors = {};
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0] ?? '');
    errors[field] =
      field === 'tenantId'
        ? t('adminConsole.auditInvalidTenant')
        : t('adminConsole.auditInvalidDate');
  }
  return { ok: false, errors };
}

/** Audit table with filters and cursor pagination (`platform:audit:read`). */
export function AuditPage() {
  const api = adminApi(getContainer().http);
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const formRef = useFocusFirstInvalid(errors);
  const [applied, setApplied] = useState<Record<string, string | undefined>>({});
  const rows = useInfiniteQuery({
    queryKey: ['admin', 'audit', applied],
    queryFn: ({ pageParam }) => api.audit({ ...applied, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateFilters(draft);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setApplied(result.params);
  }

  const items = rows.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      <PageHeader title={t('adminConsole.auditTitle')} />
      <form
        ref={formRef}
        onSubmit={apply}
        noValidate
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
      >
        <Input
          name="tenantId"
          label={t('adminConsole.auditTenant')}
          value={draft.tenantId}
          onChange={(e) => setDraft({ ...draft, tenantId: e.target.value })}
          error={errors['tenantId']}
        />
        <Input
          name="action"
          label={t('adminConsole.auditAction')}
          value={draft.action}
          onChange={(e) => setDraft({ ...draft, action: e.target.value })}
          error={errors['action']}
        />
        <Input
          name="from"
          type="datetime-local"
          label={t('adminConsole.auditFrom')}
          value={draft.from}
          onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          error={errors['from']}
        />
        <Input
          name="to"
          type="datetime-local"
          label={t('adminConsole.auditTo')}
          value={draft.to}
          onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          error={errors['to']}
        />
        <div className="flex items-end">
          <Button type="submit" variant="secondary" block>
            {t('adminConsole.auditFilter')}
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
          <EmptyState
            title={t('adminConsole.auditEmpty')}
            body={t('adminConsole.auditEmptyBody')}
          />
        )}
        {items.length > 0 && (
          <div className="overflow-x-auto rounded-card border border-border">
            <table className="w-full text-sm">
              <thead className="bg-surface-sunken text-left text-text-muted">
                <tr>
                  <th scope="col" className="p-2">
                    {t('adminConsole.auditWhen')}
                  </th>
                  <th scope="col" className="p-2">
                    {t('adminConsole.auditAction')}
                  </th>
                  <th scope="col" className="p-2">
                    {t('adminConsole.auditActorType')}
                  </th>
                  <th scope="col" className="p-2">
                    {t('adminConsole.auditActorId')}
                  </th>
                  <th scope="col" className="p-2">
                    {t('adminConsole.auditTenant')}
                  </th>
                  <th scope="col" className="p-2">
                    {t('adminConsole.auditTarget')}
                  </th>
                  <th scope="col" className="p-2">
                    {t('adminConsole.reason')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.id} className="border-t border-border">
                    <td className="p-2 whitespace-nowrap">{formatDateTime(row.createdAt)}</td>
                    <td className="p-2 font-mono">{row.action}</td>
                    <td className="p-2">{row.actorType}</td>
                    <td className="p-2 font-mono text-xs">{row.actorId}</td>
                    <td className="p-2 font-mono text-xs">{row.tenantId ?? '—'}</td>
                    <td className="p-2 font-mono text-xs">{row.targetId ?? '—'}</td>
                    <td className="p-2">{row.reason ?? '—'}</td>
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
