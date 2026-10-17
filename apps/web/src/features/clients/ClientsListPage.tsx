import type { ClientModality, ClientStatus } from '@personallife/contracts';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { ClientCard } from './ClientCard.tsx';
import { MODALITIES, STATUSES, modalityLabel, statusLabel } from './labels.ts';
import type { ClientsNav } from './nav.ts';
import { useClientsInfinite } from './queries.ts';

export interface ClientsListPageProps {
  container: Container;
  nav: ClientsNav;
}

const SEARCH_DEBOUNCE_MS = 300;

/** `/app/clients`: search, filters, infinite scroll with the cursor, badges, empty state. */
export function ClientsListPage({ container, nav }: ClientsListPageProps) {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<ClientStatus | ''>('');
  const [modality, setModality] = useState<ClientModality | ''>('');
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const query = useClientsInfinite(container, {
    q: q || undefined,
    status: status || undefined,
    modality: modality || undefined,
  });
  const { fetchNextPage, hasNextPage, isFetchingNextPage } = query;

  useEffect(() => {
    const target = sentinel.current;
    if (!target || typeof IntersectionObserver === 'undefined' || !hasNextPage) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered = q !== '' || status !== '' || modality !== '';

  return (
    <>
      <PageHeader
        title={t('clients.title')}
        actions={<Button onClick={nav.toNew}>{t('clients.newAction')}</Button>}
      />
      <form
        role="search"
        onSubmit={(e) => e.preventDefault()}
        className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]"
      >
        <label className="flex flex-col gap-1 text-sm font-medium text-text">
          {t('clients.searchLabel')}
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('clients.searchPlaceholder')}
            className="min-h-12 rounded-card border border-border bg-surface-raised px-3 text-base text-text placeholder:text-text-muted"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-text">
          {t('clients.filterStatus')}
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as ClientStatus | '')}
            className="min-h-12 rounded-card border border-border bg-surface-raised px-3 text-base text-text"
          >
            <option value="">{t('clients.filterAllStatus')}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-text">
          {t('clients.filterModality')}
          <select
            value={modality}
            onChange={(e) => setModality(e.target.value as ClientModality | '')}
            className="min-h-12 rounded-card border border-border bg-surface-raised px-3 text-base text-text"
          >
            <option value="">{t('clients.filterAllModality')}</option>
            {MODALITIES.map((m) => (
              <option key={m} value={m}>
                {modalityLabel(m)}
              </option>
            ))}
          </select>
        </label>
      </form>

      {query.isPending && <Skeleton lines={6} />}
      {query.isError && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-card bg-danger-soft p-4 text-danger-soft-fg"
        >
          <p>
            {t('clients.loadError')}{' '}
            {isHttpError(query.error) ? tError(query.error.code) : t('common.networkError')}
          </p>
          <Button variant="secondary" onClick={() => void query.refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}
      {query.isSuccess && items.length === 0 && (
        <EmptyState
          title={filtered ? t('clients.emptyFilteredTitle') : t('clients.emptyTitle')}
          body={filtered ? t('clients.emptyFilteredBody') : t('clients.emptyBody')}
          action={
            !filtered ? <Button onClick={nav.toNew}>{t('clients.newAction')}</Button> : undefined
          }
        />
      )}
      {items.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('clients.title')}>
          {items.map((client) => (
            <ClientCard
              key={client.id}
              client={client}
              href={nav.detailHref(client.id)}
              onOpen={nav.toDetail}
            />
          ))}
        </ul>
      )}
      <div ref={sentinel} aria-hidden="true" className="h-1" />
      {hasNextPage && (
        <div className="flex justify-center py-4">
          <Button
            variant="secondary"
            loading={isFetchingNextPage}
            loadingLabel={t('clients.loadingMore')}
            onClick={() => void fetchNextPage()}
          >
            {t('clients.loadMore')}
          </Button>
        </div>
      )}
      {query.isSuccess && !hasNextPage && items.length > 0 && (
        <p className="py-4 text-center text-sm text-text-muted">{t('clients.listEnd')}</p>
      )}
    </>
  );
}
