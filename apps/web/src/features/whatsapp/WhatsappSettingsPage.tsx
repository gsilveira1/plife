import { useState, type FormEvent } from 'react';
import {
  BotCenterPhoneNumber,
  type ConnectWhatsappInstanceResponse,
  type TenantWhatsappStatus,
  type WhatsappConnectMethod,
} from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Input } from '../../components/Input.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { formatPrice } from '../../utils/money.ts';
import { Select } from '../admin/fields.tsx';
import {
  useConnectWhatsappInstance,
  usePublishWhatsappBot,
  useWhatsappStatus,
} from './api.ts';

function formatEntitlementRule(status: TenantWhatsappStatus): string {
  if (status.override === true) return t('whatsapp.ruleAdminEnabled');
  if (status.override === false) return t('whatsapp.ruleAdminDisabled');
  return status.planIncluded ? t('whatsapp.rulePlanIncluded') : t('whatsapp.rulePlanNotIncluded');
}

function formatInstanceStatus(status: TenantWhatsappStatus['instanceStatus']): string {
  if (!status) return t('whatsapp.instanceStatusNone');
  return t(`whatsapp.instanceStatus_${status}`);
}

export function WhatsappSettingsPage() {
  const container = getContainer();
  const status = useWhatsappStatus(container);
  const connectInstance = useConnectWhatsappInstance(container);
  const publishBot = usePublishWhatsappBot(container);

  const [method, setMethod] = useState<WhatsappConnectMethod>('qrcode');
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | undefined>(undefined);
  const [connectionResult, setConnectionResult] = useState<ConnectWhatsappInstanceResponse | null>(
    null,
  );

  const toast = (message: string, kind: 'success' | 'error' = 'success') =>
    container.uiStore.getState().pushToast(message, kind);

  async function handleConnect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPhoneError(undefined);
    const trimmedPhone = phone.trim();
    if (method === 'pairing_code' || trimmedPhone.length > 0) {
      if (!BotCenterPhoneNumber.safeParse(trimmedPhone).success) {
        setPhoneError(t('whatsapp.connectPhoneInvalid'));
        return;
      }
    }
    try {
      const res = await connectInstance.mutateAsync({
        method,
        phone: trimmedPhone.length > 0 ? trimmedPhone : undefined,
      });
      setConnectionResult(res);
      toast(t('whatsapp.connectedToast'), 'success');
    } catch (error) {
      toast(isHttpError(error) ? tError(error.code) : t('common.unknownError'), 'error');
    }
  }

  async function handlePublishBot() {
    try {
      await publishBot.mutateAsync();
      toast(t('whatsapp.botPublishedToast'), 'success');
    } catch (error) {
      toast(isHttpError(error) ? tError(error.code) : t('common.unknownError'), 'error');
    }
  }

  const methodOptions = [
    { value: 'qrcode', label: t('whatsapp.connectMethodQrcode') },
    { value: 'pairing_code', label: t('whatsapp.connectMethodPairingCode') },
  ];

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
                  {status.data.enabled
                    ? t('whatsapp.statusEnabled')
                    : t('whatsapp.statusDisabled')}
                </dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-xs font-medium text-text-muted">{t('whatsapp.planLabel')}</dt>
                <dd className="text-base font-semibold text-text">{status.data.plan}</dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-xs font-medium text-text-muted">{t('whatsapp.ruleLabel')}</dt>
                <dd className="text-sm font-medium text-text">
                  {formatEntitlementRule(status.data)}
                </dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-xs font-medium text-text-muted">
                  {t('whatsapp.addonPriceLabel')}
                </dt>
                <dd className="text-sm font-semibold text-text">
                  {formatPrice(status.data.priceCents)}
                </dd>
              </div>
            </dl>
          </section>

          {!status.data.enabled ? (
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
          ) : (
            <>
              <section
                aria-labelledby="whatsapp-instance-title"
                className="flex flex-col gap-4 rounded-card border border-border bg-surface-raised p-4 shadow-card"
              >
                <h2 id="whatsapp-instance-title" className="text-lg font-semibold text-text">
                  {t('whatsapp.instanceSectionTitle')}
                </h2>
                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="flex flex-col">
                    <dt className="text-xs font-medium text-text-muted">
                      {t('whatsapp.instanceIdLabel')}
                    </dt>
                    <dd className="font-mono text-sm text-text">
                      {connectionResult?.instanceId ??
                        status.data.instanceId ??
                        t('whatsapp.instanceNotProvisioned')}
                    </dd>
                  </div>
                  <div className="flex flex-col">
                    <dt className="text-xs font-medium text-text-muted">
                      {t('whatsapp.instanceStatusLabel')}
                    </dt>
                    <dd className="text-sm font-semibold text-text">
                      {formatInstanceStatus(
                        connectionResult?.status ?? status.data.instanceStatus,
                      )}
                    </dd>
                  </div>
                  <div className="flex flex-col">
                    <dt className="text-xs font-medium text-text-muted">
                      {t('whatsapp.phoneMaskedLabel')}
                    </dt>
                    <dd className="text-sm text-text">
                      {status.data.phoneMasked ?? t('whatsapp.phoneMaskedNone')}
                    </dd>
                  </div>
                </dl>

                <form
                  onSubmit={handleConnect}
                  noValidate
                  className="flex max-w-md flex-col gap-3"
                >
                  <Select
                    name="method"
                    label={t('whatsapp.connectMethodLabel')}
                    options={methodOptions}
                    value={method}
                    onChange={(e) => setMethod(e.target.value as WhatsappConnectMethod)}
                  />
                  <Input
                    name="phone"
                    label={t('whatsapp.connectPhoneLabel')}
                    hint={t('whatsapp.connectPhoneHint')}
                    inputMode="numeric"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    error={phoneError}
                  />
                  <div>
                    <Button
                      type="submit"
                      loading={connectInstance.isPending}
                      loadingLabel={t('whatsapp.connecting')}
                    >
                      {t('whatsapp.connectAction')}
                    </Button>
                  </div>
                </form>

                {connectionResult?.eventsUrl && (
                  <div className="rounded-card bg-primary-soft p-3 text-sm text-primary-soft-fg">
                    <span className="font-semibold">{t('whatsapp.eventsUrlLabel')}: </span>
                    <span className="font-mono">{connectionResult.eventsUrl}</span>
                  </div>
                )}
                {connectionResult?.pairingCode && (
                  <div className="rounded-card bg-primary-soft p-3 text-sm text-primary-soft-fg">
                    <span className="font-semibold">{t('whatsapp.pairingCodeLabel')}: </span>
                    <span className="font-mono font-bold">{connectionResult.pairingCode}</span>
                  </div>
                )}
              </section>

              <section
                aria-labelledby="whatsapp-bot-title"
                className="flex flex-col gap-3 rounded-card border border-border bg-surface-raised p-4 shadow-card"
              >
                <h2 id="whatsapp-bot-title" className="text-lg font-semibold text-text">
                  {t('whatsapp.botSectionTitle')}
                </h2>
                <p className="text-sm text-text-muted">{t('whatsapp.botBody')}</p>
                <div className="text-sm">
                  <span className="text-text-muted">{t('whatsapp.botStatusLabel')}: </span>
                  <span className="font-semibold text-text">
                    {status.data.botPublished
                      ? t('whatsapp.botPublishedYes')
                      : t('whatsapp.botPublishedNo')}
                  </span>
                </div>
                <div>
                  <Button
                    variant="secondary"
                    loading={publishBot.isPending}
                    loadingLabel={t('whatsapp.publishingBot')}
                    onClick={() => void handlePublishBot()}
                  >
                    {t('whatsapp.publishBotAction')}
                  </Button>
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </>
  );
}
