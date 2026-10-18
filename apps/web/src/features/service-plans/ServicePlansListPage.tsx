import type { ServicePlan } from '@personallife/contracts';
import { useEffect, useState, type MouseEvent } from 'react';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { clientsCountLabel, priceLabel, resultsLabel } from './format.ts';
import type { ServicePlansNav } from './nav.ts';
import { useServicePlansInfinite } from './queries.ts';

export interface ServicePlansListPageProps {
  container: Container;
  nav: ServicePlansNav;
}

const SEARCH_DEBOUNCE_MS = 300;

/** The text of the search field and the query text, which follows it after a pause of 300 ms. */
function useDebouncedSearch() {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);
  return { search, setSearch, q };
}

interface PlanSearchFormProps {
  search: string;
  onSearch: (value: string) => void;
  includeInactive: boolean;
  onIncludeInactive: (value: boolean) => void;
}

/** The search field and the filter of the inactive plans. */
function PlanSearchForm({
  search,
  onSearch,
  includeInactive,
  onIncludeInactive,
}: PlanSearchFormProps) {
  return (
    <form
      role="search"
      onSubmit={(e) => e.preventDefault()}
      className="mb-4 grid items-end gap-3 sm:grid-cols-[1fr_auto]"
    >
      <label className="flex flex-col gap-1 text-sm font-medium text-text">
        {t('servicePlans.searchLabel')}
        <input
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={t('servicePlans.searchPlaceholder')}
          className="min-h-12 rounded-card border border-border-strong bg-surface-raised px-3 text-base text-text placeholder:text-text-muted"
        />
      </label>
      <label className="flex min-h-12 items-center gap-2 text-sm font-medium text-text">
        <input
          type="checkbox"
          checked={includeInactive}
          onChange={(e) => onIncludeInactive(e.target.checked)}
          className="size-5 accent-primary"
        />
        {t('servicePlans.showInactive')}
      </label>
    </form>
  );
}

/** The error of the list read, with a retry. */
function PlansLoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-card bg-danger-soft p-4 text-danger-soft-fg"
    >
      <p>
        {t('servicePlans.loadError')}{' '}
        {isHttpError(error) ? tError(error.code) : t('common.networkError')}
      </p>
      <Button variant="secondary" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  );
}

/** The button that reads the next cursor page. */
function MorePlans({ loading, onMore }: { loading: boolean; onMore: () => void }) {
  return (
    <div className="flex justify-center py-4">
      <Button
        variant="secondary"
        loading={loading}
        loadingLabel={t('servicePlans.loadingMore')}
        onClick={onMore}
      >
        {t('servicePlans.loadMore')}
      </Button>
    </div>
  );
}

/** `/app/service-plans`: search, the inactive filter, the cursor pages, and one card for each plan. */
export function ServicePlansListPage({ container, nav }: ServicePlansListPageProps) {
  const { search, setSearch, q } = useDebouncedSearch();
  const [includeInactive, setIncludeInactive] = useState(false);
  const canWrite = container.authStore.getState().can('service-plan:write');

  const query = useServicePlansInfinite(container, { q: q || undefined, includeInactive });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered = q !== '' || includeInactive;
  const newAction = canWrite ? (
    <Button onClick={nav.toNew}>{t('servicePlans.newAction')}</Button>
  ) : undefined;

  return (
    <>
      <PageHeader title={t('servicePlans.title')} actions={newAction} />
      <p className="mb-4 text-sm text-text-muted">{t('servicePlans.intro')}</p>
      <PlanSearchForm
        search={search}
        onSearch={setSearch}
        includeInactive={includeInactive}
        onIncludeInactive={setIncludeInactive}
      />
      {/* P2-W13: always mounted, so a screen reader reads each change of the text. */}
      <p role="status" aria-live="polite" className="sr-only">
        {query.isSuccess ? resultsLabel(items.length, query.hasNextPage) : ''}
      </p>
      {query.isPending && <Skeleton lines={4} />}
      {query.isError && <PlansLoadError error={query.error} onRetry={() => void query.refetch()} />}
      {query.isSuccess && items.length === 0 && (
        <EmptyState
          title={filtered ? t('servicePlans.emptyFilteredTitle') : t('servicePlans.emptyTitle')}
          body={filtered ? t('servicePlans.emptyFilteredBody') : t('servicePlans.emptyBody')}
          action={filtered ? undefined : newAction}
        />
      )}
      {items.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('servicePlans.title')}>
          {items.map((plan) => (
            <PlanCard key={plan.id} plan={plan} nav={nav} canWrite={canWrite} />
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <MorePlans loading={query.isFetchingNextPage} onMore={() => void query.fetchNextPage()} />
      )}
    </>
  );
}

function PlanCard({
  plan,
  nav,
  canWrite,
}: {
  plan: ServicePlan;
  nav: ServicePlansNav;
  canWrite: boolean;
}) {
  // The `{' '}` text nodes keep the words apart in the name of the link (P2-W6). A flex container does
  // not show a text node with only a space.
  const body = (
    <>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-base font-semibold text-text">{plan.name}</span>{' '}
        <span className="text-sm text-text">{priceLabel(plan.priceCents, plan.period)}</span>{' '}
        <span className="text-xs text-text-muted">{clientsCountLabel(plan.activeClients)}</span>
      </div>{' '}
      <span
        className={
          plan.active
            ? 'shrink-0 rounded-card bg-success-soft px-2 py-0.5 text-xs font-medium text-success-soft-fg'
            : 'shrink-0 rounded-card bg-surface-sunken px-2 py-0.5 text-xs font-medium text-text-muted'
        }
      >
        {plan.active ? t('servicePlans.active') : t('servicePlans.inactive')}
      </span>
    </>
  );
  const cardClass =
    'flex min-h-16 items-center justify-between gap-3 rounded-card border border-border bg-surface-raised px-4 py-3 shadow-card';
  if (!canWrite) {
    return (
      <li>
        <div className={cardClass}>{body}</div>
      </li>
    );
  }
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    nav.toEdit(plan.id);
  }
  return (
    <li>
      <a href={nav.editHref(plan.id)} onClick={handleClick} className={cardClass}>
        {/* P2-W6: no aria-label, so the name of the link keeps the price, the clients, and the status. */}
        <span className="sr-only">{t('servicePlans.openPlan')} </span>
        {body}
      </a>
    </li>
  );
}
