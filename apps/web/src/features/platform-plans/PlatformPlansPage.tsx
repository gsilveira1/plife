import { DEFAULT_WHATSAPP_BY_PLAN, type PlatformPlanCatalog } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import { isHttpError } from '../../services/http.ts';
import { cn } from '../../utils/cn.ts';
import { formatPrice } from '../../utils/money.ts';
import { usePlatformPlans } from './api.ts';

type PlanEntry = PlatformPlanCatalog['plans'][number];

/** "até 5" for a limit, "sem limite" for null. */
export function formatClientLimit(limit: number | null): string {
  return limit === null
    ? t('platformPlans.noLimit')
    : t('platformPlans.clientsUpTo', { count: limit });
}

function PlanCard({ entry, current }: { entry: PlanEntry; current: boolean }) {
  const whatsappIncluded = entry.whatsappIncluded ?? DEFAULT_WHATSAPP_BY_PLAN[entry.plan];
  return (
    <li
      aria-current={current ? 'true' : undefined}
      className={cn(
        'flex flex-col gap-3 rounded-card border bg-surface-raised p-4 shadow-card',
        current ? 'border-2 border-primary' : 'border-border',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-text">{entry.plan}</h2>
        {current && (
          <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary-soft-fg">
            {t('platformPlans.currentPlan')}
          </span>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <div className="flex flex-col">
          <dt className="text-xs font-medium text-text-muted">{t('platformPlans.clientsLabel')}</dt>
          <dd className="text-base font-semibold text-text">
            {formatClientLimit(entry.clientLimit)}
          </dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-xs font-medium text-text-muted">{t('platformPlans.priceLabel')}</dt>
          <dd className="text-base font-semibold text-text">{formatPrice(entry.priceCents)}</dd>
        </div>
        <div className="col-span-2 flex flex-col">
          <dt className="text-xs font-medium text-text-muted">
            {t('platformPlans.whatsappLabel')}
          </dt>
          <dd className="text-sm font-semibold text-text">
            {whatsappIncluded
              ? t('platformPlans.whatsappIncluded')
              : t('platformPlans.whatsappPaidAddon')}
          </dd>
        </div>
      </dl>
    </li>
  );
}

/** RN43: the platform plans, read only. The trainer sees the limits, the prices, and the current plan. */
export function PlatformPlansPage() {
  const catalog = usePlatformPlans();
  return (
    <>
      <PageHeader title={t('platformPlans.title')} subtitle={t('platformPlans.subtitle')} />
      {catalog.isPending && <Skeleton lines={4} />}
      {catalog.isError && (
        <EmptyState
          title={t('platformPlans.loadError')}
          body={isHttpError(catalog.error) ? tError(catalog.error.code) : t('common.networkError')}
          action={
            <Button variant="secondary" onClick={() => void catalog.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      )}
      {catalog.data && (
        <>
          <ul className="grid gap-3 sm:grid-cols-2">
            {catalog.data.plans.map((entry) => (
              <PlanCard
                key={entry.plan}
                entry={entry}
                current={entry.plan === catalog.data.currentPlan}
              />
            ))}
          </ul>
          {catalog.data.whatsappPriceCents !== undefined &&
            catalog.data.whatsappPriceCents !== null && (
              <p className="mt-3 text-sm text-text-muted">
                {t('platformPlans.whatsappAddonPrice', {
                  price: formatPrice(catalog.data.whatsappPriceCents),
                })}
              </p>
            )}
          <p className="mt-4 text-sm text-text-muted">{t('platformPlans.changeHint')}</p>
        </>
      )}
    </>
  );
}
