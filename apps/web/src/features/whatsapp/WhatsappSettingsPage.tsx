import type { TenantWhatsappStatus } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { formatPrice } from '../../utils/money.ts';
import { useWhatsappStatus } from './api.ts';
import { WhatsappConnectionSection } from './WhatsappConnection.tsx';

function formatEntitlementRule(status: TenantWhatsappStatus): string {
  if (status.override === true) return t('whatsapp.ruleAdminEnabled');
  if (status.override === false) return t('whatsapp.ruleAdminDisabled');
  return status.planIncluded ? t('whatsapp.rulePlanIncluded') : t('whatsapp.rulePlanNotIncluded');
}

function EntitlementSection({ status }: { status: TenantWhatsappStatus }) {
  return (
    <section
      aria-labelledby="whatsapp-entitlement-title"
      className="flex flex-col gap-3 rounded-card border border-border bg-surface-raised p-4 shadow-card"
    >
      <h2 id="whatsapp-entitlement-title" className="text-lg font-semibold text-text">
        {t('whatsapp.statusSectionTitle')}
      </h2>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col">
          <dt className="text-xs font-medium text-text-muted">{t('whatsapp.statusLabel')}</dt>
          <dd className="text-base font-semibold text-text">
            {status.enabled ? t('whatsapp.statusEnabled') : t('whatsapp.statusDisabled')}
          </dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-xs font-medium text-text-muted">{t('whatsapp.planLabel')}</dt>
          <dd className="text-base font-semibold text-text">{status.plan}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-xs font-medium text-text-muted">{t('whatsapp.ruleLabel')}</dt>
          <dd className="text-sm font-medium text-text">{formatEntitlementRule(status)}</dd>
        </div>
        <div className="flex flex-col">
          <dt className="text-xs font-medium text-text-muted">{t('whatsapp.addonPriceLabel')}</dt>
          <dd className="text-sm font-semibold text-text">{formatPrice(status.priceCents)}</dd>
        </div>
      </dl>
    </section>
  );
}

function PaidFeatureBanner() {
  return (
    <section
      aria-labelledby="whatsapp-paid-banner-title"
      className="flex flex-col gap-3 rounded-card border border-border bg-primary-soft p-4 text-primary-soft-fg"
    >
      <h2 id="whatsapp-paid-banner-title" className="text-lg font-semibold">
        {t('whatsapp.paidBannerTitle')}
      </h2>
      <p className="text-sm">{t('whatsapp.paidBannerBody')}</p>
      <div>
        <a
          href="/app/account/plans"
          className="inline-flex min-h-11 items-center justify-center rounded-card bg-primary px-4 text-sm font-semibold text-primary-fg"
        >
          {t('whatsapp.paidBannerAction')}
        </a>
      </div>
    </section>
  );
}

export function WhatsappSettingsPage() {
  const container = getContainer();
  const status = useWhatsappStatus(container);

  return (
    <>
      <PageHeader title={t('whatsapp.title')} subtitle={t('whatsapp.subtitle')} />
      {status.isPending && <Skeleton lines={4} />}
      {status.isError && (
        <EmptyState
          title={t('whatsapp.loadError')}
          body={isHttpError(status.error) ? tError(status.error.code) : t('common.networkError')}
          action={
            <Button variant="secondary" onClick={() => void status.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      )}
      {status.data && (
        <div className="flex flex-col gap-6">
          <EntitlementSection status={status.data} />
          {status.data.enabled ? (
            <WhatsappConnectionSection container={container} status={status.data} />
          ) : (
            <PaidFeatureBanner />
          )}
        </div>
      )}
    </>
  );
}
