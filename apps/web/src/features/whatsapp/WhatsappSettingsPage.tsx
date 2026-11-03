import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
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
import { cn } from '../../utils/cn.ts';
import { formatPrice } from '../../utils/money.ts';
import { Select } from '../admin/fields.tsx';
import { QrCode } from '../auth/QrCode.tsx';
import { useConnectWhatsappInstance, useSetWhatsappBot, useWhatsappStatus } from './api.ts';

function formatEntitlementRule(status: TenantWhatsappStatus): string {
  if (status.override === true) return t('whatsapp.ruleAdminEnabled');
  if (status.override === false) return t('whatsapp.ruleAdminDisabled');
  return status.planIncluded ? t('whatsapp.rulePlanIncluded') : t('whatsapp.rulePlanNotIncluded');
}

function formatInstanceStatus(status: TenantWhatsappStatus['instanceStatus']): string {
  if (!status) return t('whatsapp.instanceStatusNone');
  return t(`whatsapp.instanceStatus_${status}`);
}

interface BotSwitchProps {
  checked: boolean;
  hasInstance: boolean;
  busy: boolean;
  onToggle: (next: boolean) => void;
}

/** Accessible on/off switch of the tenant bot: the state is text + position, never color alone. */
function BotSwitch({ checked, hasInstance, busy, onToggle }: BotSwitchProps) {
  const labelId = useId();
  const hintId = useId();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-labelledby={labelId}
          aria-describedby={hasInstance ? undefined : hintId}
          aria-busy={busy || undefined}
          disabled={!hasInstance || busy}
          onClick={() => onToggle(!checked)}
          className={cn(
            'inline-flex min-h-11 min-w-14 items-center rounded-full border border-border-strong p-1 transition-colors',
            'disabled:cursor-not-allowed disabled:opacity-60',
            checked ? 'bg-success justify-end' : 'bg-surface-sunken justify-start',
          )}
        >
          <span aria-hidden="true" className="size-8 rounded-full bg-surface-raised shadow-card" />
        </button>
        <span id={labelId} className="text-sm font-medium text-text">
          {t('whatsapp.botSwitchLabel')}
        </span>
        <span className="text-sm font-semibold text-text">
          {busy
            ? t('whatsapp.botToggling')
            : checked
              ? t('whatsapp.botPublishedYes')
              : t('whatsapp.botPublishedNo')}
        </span>
      </div>
      {!hasInstance && (
        <p id={hintId} className="text-sm text-text-muted">
          {t('whatsapp.botNeedsInstance')}
        </p>
      )}
    </div>
  );
}

type StreamStatus = 'idle' | 'waiting' | 'ready' | 'connected' | 'expired' | 'error';

export function WhatsappSettingsPage() {
  const container = getContainer();
  const status = useWhatsappStatus(container);
  const connectInstance = useConnectWhatsappInstance(container);
  const setBot = useSetWhatsappBot(container);

  const [method, setMethod] = useState<WhatsappConnectMethod>('qrcode');
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | undefined>(undefined);
  const [connectionResult, setConnectionResult] = useState<ConnectWhatsappInstanceResponse | null>(
    null,
  );

  const [qrBase64, setQrBase64] = useState<string | null>(null);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [streamStatus, setStreamStatus] = useState<StreamStatus>('idle');
  const eventSourceRef = useRef<EventSource | null>(null);

  const toast = useCallback(
    (message: string, kind: 'success' | 'error' = 'success') =>
      container.uiStore.getState().pushToast(message, kind),
    [container],
  );

  const closeEventSource = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      closeEventSource();
    };
  }, [closeEventSource]);

  const subscribeSse = useCallback(
    (eventsUrl: string) => {
      closeEventSource();
      setQrBase64(null);
      setQrCode(null);
      setPairingCode(null);
      setStreamStatus('waiting');

      if (typeof EventSource === 'undefined') {
        setStreamStatus('ready');
        return;
      }

      try {
        const es = new EventSource(eventsUrl);
        eventSourceRef.current = es;

        const handlePayload = (rawData: string) => {
          try {
            const parsed = JSON.parse(rawData) as {
              type?: string;
              png_base64?: string;
              code?: string;
              status?: string;
            };
            if (parsed.type === 'qrcode') {
              if (parsed.png_base64) setQrBase64(parsed.png_base64);
              if (parsed.code) setQrCode(parsed.code);
              setStreamStatus('ready');
            } else if (parsed.type === 'pairing_code' && parsed.code) {
              setPairingCode(parsed.code);
              setStreamStatus('ready');
            } else if (parsed.type === 'status') {
              if (parsed.status === 'connected') {
                setStreamStatus('connected');
                closeEventSource();
                void status.refetch();
                toast(t('whatsapp.connectionSuccess'), 'success');
              }
            } else if (parsed.type === 'expired') {
              setStreamStatus('expired');
              closeEventSource();
            }
          } catch {
            // Non-JSON or malformed payload
          }
        };

        es.addEventListener('qrcode', (ev) => handlePayload((ev as MessageEvent<string>).data));
        es.addEventListener('pairing_code', (ev) =>
          handlePayload((ev as MessageEvent<string>).data),
        );
        es.addEventListener('status', (ev) => handlePayload((ev as MessageEvent<string>).data));
        es.addEventListener('expired', (ev) => handlePayload((ev as MessageEvent<string>).data));
        es.onmessage = (ev) => handlePayload(String(ev.data));
        es.onerror = () => {
          if (es.readyState === EventSource.CLOSED) {
            closeEventSource();
          }
        };
      } catch {
        setStreamStatus('error');
      }
    },
    [closeEventSource, status, toast],
  );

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
      if (res.pairingCode) {
        setPairingCode(res.pairingCode);
        setStreamStatus('ready');
      }
      if (res.eventsUrl) {
        subscribeSse(res.eventsUrl);
      }
      toast(t('whatsapp.connectedToast'), 'success');
    } catch (error) {
      toast(isHttpError(error) ? tError(error.code) : t('common.unknownError'), 'error');
    }
  }

  async function handleToggleBot(next: boolean) {
    try {
      await setBot.mutateAsync({ enabled: next });
      toast(t(next ? 'whatsapp.botEnabledToast' : 'whatsapp.botDisabledToast'), 'success');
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
                  {status.data.enabled ? t('whatsapp.statusEnabled') : t('whatsapp.statusDisabled')}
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
                      {formatInstanceStatus(connectionResult?.status ?? status.data.instanceStatus)}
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

                <form onSubmit={handleConnect} noValidate className="flex max-w-md flex-col gap-3">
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

                {connectionResult && (
                  <div
                    className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4 shadow-sm"
                    data-testid="whatsapp-connect-panel"
                  >
                    {streamStatus === 'connected' ? (
                      <div className="flex flex-col items-center gap-2 py-4 text-center">
                        <div className="flex size-12 items-center justify-center rounded-full bg-success-soft text-2xl font-bold text-success">
                          ✓
                        </div>
                        <p className="text-base font-semibold text-text">
                          {t('whatsapp.connectionSuccess')}
                        </p>
                      </div>
                    ) : streamStatus === 'expired' ? (
                      <div className="rounded-card bg-danger-soft p-3 text-center text-sm text-danger-soft-fg">
                        {t('whatsapp.connectionExpired')}
                      </div>
                    ) : (
                      <>
                        {method === 'qrcode' && (
                          <div className="flex flex-col items-center gap-3 text-center">
                            {qrBase64 ? (
                              <img
                                src={`data:image/png;base64,${qrBase64}`}
                                alt={t('whatsapp.qrCodeAlt')}
                                className="size-60 rounded-card border border-border bg-white p-2 shadow-card"
                                data-testid="whatsapp-qrcode-img"
                              />
                            ) : qrCode ? (
                              <div
                                className="rounded-card border border-border bg-white p-2 shadow-card"
                                data-testid="whatsapp-qrcode-svg"
                              >
                                <QrCode value={qrCode} label={t('whatsapp.qrCodeAlt')} />
                              </div>
                            ) : (
                              <div className="flex size-60 flex-col items-center justify-center rounded-card border border-dashed border-border bg-surface-raised p-4 text-center text-xs text-text-muted">
                                <span className="mb-2 text-2xl">⏳</span>
                                {t('whatsapp.qrWaiting')}
                              </div>
                            )}
                            <p className="max-w-xs text-xs text-text-muted">
                              {t('whatsapp.qrInstruction')}
                            </p>
                          </div>
                        )}

                        {(pairingCode || connectionResult.pairingCode) && (
                          <div className="flex flex-col items-center gap-2 text-center">
                            <p className="text-xs text-text-muted">
                              {t('whatsapp.pairingInstruction')}
                            </p>
                            <div
                              className="rounded-card border border-primary bg-primary-soft px-6 py-3 font-mono text-2xl font-bold tracking-widest text-primary-soft-fg"
                              data-testid="whatsapp-pairing-code"
                            >
                              {pairingCode ?? connectionResult.pairingCode}
                            </div>
                          </div>
                        )}

                        {connectionResult.eventsUrl && (
                          <div className="rounded-card border border-border bg-surface-raised p-2 text-xs text-text-muted">
                            <span className="font-semibold">{t('whatsapp.eventsUrlLabel')}: </span>
                            <span className="break-all font-mono text-[11px]">
                              {connectionResult.eventsUrl}
                            </span>
                          </div>
                        )}
                      </>
                    )}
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
                <BotSwitch
                  checked={status.data.botPublished}
                  hasInstance={status.data.instanceId !== null}
                  busy={setBot.isPending}
                  onToggle={(next) => void handleToggleBot(next)}
                />
              </section>
            </>
          )}
        </div>
      )}
    </>
  );
}
