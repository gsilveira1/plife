import { useEffect, useState, type FormEvent } from 'react';
import {
  WhatsappPhoneNumber,
  type ConnectWhatsappInstanceRequest,
  type TenantWhatsappStatus,
  type WhatsappConnectionDto,
  type WhatsappConnectMethod,
  type WhatsappInstanceStatus,
} from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { Select } from '../admin/fields.tsx';
import { QrCode } from '../auth/QrCode.tsx';
import { useConnectWhatsappInstance, useWhatsappConnection, whatsappKeys } from './api.ts';

function formatInstanceStatus(status: WhatsappInstanceStatus | null): string {
  return status ? t(`whatsapp.instanceStatus_${status}`) : t('whatsapp.instanceStatusNone');
}

/**
 * Text of the live region: what the trainer must know or do in the current state of the connection. Without
 * `started`, this page only read the state, so it has no result of a pairing to tell.
 */
function connectionMessage(
  connection: WhatsappConnectionDto,
  started: WhatsappConnectMethod | null,
) {
  switch (connection.status) {
    case 'connected':
      return started ? t('whatsapp.connectionSuccess') : '';
    case 'disconnected':
      return started ? t('whatsapp.connectionExpired') : '';
    case 'banned':
      return t('whatsapp.connectionBanned');
    default:
      if (connection.pairingCode) return t('whatsapp.pairingInstruction');
      if (started === 'pairing_code') return t('whatsapp.pairingWaiting');
      if (connection.qrCode) return t('whatsapp.qrInstruction');
      return started ? t('whatsapp.qrWaiting') : '';
  }
}

interface ConnectionPanelProps {
  /** The method of the pairing that this page started, or null. */
  started: WhatsappConnectMethod | null;
  connection: WhatsappConnectionDto | undefined;
}

/** QR code or pairing code of the connection in progress. */
function ConnectionCode({ started, connection }: ConnectionPanelProps) {
  if (connection?.status !== 'connecting' && connection?.status !== 'created') return null;
  if (connection.pairingCode) {
    return (
      <p className="rounded-card border border-primary bg-primary-soft px-6 py-3 text-center font-mono text-2xl font-bold tracking-widest text-primary-soft-fg">
        {connection.pairingCode}
      </p>
    );
  }
  if (connection.qrCode && started !== 'pairing_code') {
    return <QrCode value={connection.qrCode} label={t('whatsapp.qrCodeAlt')} />;
  }
  return null;
}

/** The live region stays mounted (empty before a connection), so a screen reader reads each new state. */
function ConnectionPanel({ started, connection }: ConnectionPanelProps) {
  return (
    <div className="flex max-w-md flex-col gap-4">
      <ConnectionCode started={started} connection={connection} />
      <p role="status" className="text-sm text-text">
        {connection ? connectionMessage(connection, started) : ''}
      </p>
    </div>
  );
}

interface ConnectFormProps {
  busy: boolean;
  onConnect: (request: ConnectWhatsappInstanceRequest) => void;
}

function ConnectForm({ busy, onConnect }: ConnectFormProps) {
  const [method, setMethod] = useState<WhatsappConnectMethod>('qrcode');
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | undefined>(undefined);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPhoneError(undefined);
    if (method === 'qrcode') return onConnect({ method });
    const parsed = WhatsappPhoneNumber.safeParse(phone.trim());
    if (!parsed.success) return setPhoneError(t('whatsapp.connectPhoneInvalid'));
    onConnect({ method, phone: parsed.data });
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex max-w-md flex-col gap-3">
      <Select
        name="method"
        label={t('whatsapp.connectMethodLabel')}
        options={[
          { value: 'qrcode', label: t('whatsapp.connectMethodQrcode') },
          { value: 'pairing_code', label: t('whatsapp.connectMethodPairingCode') },
        ]}
        value={method}
        onChange={(e) => setMethod(e.target.value as WhatsappConnectMethod)}
      />
      {method === 'pairing_code' && (
        <Input
          name="phone"
          label={t('whatsapp.connectPhoneLabel')}
          hint={t('whatsapp.connectPhoneHint')}
          inputMode="numeric"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={phoneError}
        />
      )}
      <div>
        <Button type="submit" loading={busy} loadingLabel={t('whatsapp.connecting')}>
          {t('whatsapp.connectAction')}
        </Button>
      </div>
    </form>
  );
}

function InstanceDetails({ items }: { items: { label: string; value: string }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {items.map(({ label, value }) => (
        <div key={label} className="flex flex-col">
          <dt className="text-xs font-medium text-text-muted">{label}</dt>
          <dd className="text-sm font-semibold text-text">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface WhatsappConnectionSectionProps {
  container: Container;
  status: TenantWhatsappStatus;
}

const LIVE_STATUSES: readonly (WhatsappInstanceStatus | null)[] = [
  'created',
  'connecting',
  'connected',
];

/** The route of the live read needs `tenant:manage`, and it has a use only for a number that can be online. */
function canReadLive(container: Container, status: TenantWhatsappStatus): boolean {
  const permissions = container.authStore.getState().user?.permissions ?? [];
  return (
    status.configured &&
    LIVE_STATUSES.includes(status.instanceStatus) &&
    permissions.includes('tenant:manage')
  );
}

/** Connection of the WhatsApp number of the tenant: the state, the connect form, and the live QR code. */
export function WhatsappConnectionSection({ container, status }: WhatsappConnectionSectionProps) {
  const connect = useConnectWhatsappInstance(container);
  /** The method of the pairing that this page started, or null. */
  const [started, setStarted] = useState<WhatsappConnectMethod | null>(null);
  const live = useWhatsappConnection(container, started !== null || canReadLive(container, status));
  const connection = live.data;
  const liveStatus = connection?.status;
  const storedStatus = status.instanceStatus;
  const instanceStatus = liveStatus ?? storedStatus;

  // The live read also corrects the stored status in the API (a webhook can be lost).
  useEffect(() => {
    if (liveStatus === undefined || liveStatus === storedStatus) return;
    void container.queryClient.invalidateQueries({ queryKey: whatsappKeys.status });
  }, [liveStatus, storedStatus, container]);

  const justConnected = started !== null && liveStatus === 'connected';
  useEffect(() => {
    if (!justConnected) return;
    container.uiStore.getState().pushToast(t('whatsapp.connectionSuccess'), 'success');
  }, [justConnected, container]);

  async function handleConnect(request: ConnectWhatsappInstanceRequest) {
    try {
      await connect.mutateAsync(request);
      setStarted(request.method);
    } catch (error) {
      const message = isHttpError(error) ? tError(error.code) : t('common.unknownError');
      container.uiStore.getState().pushToast(message, 'error');
    }
  }

  return (
    <section
      aria-labelledby="whatsapp-instance-title"
      className="flex flex-col gap-4 rounded-card border border-border bg-surface-raised p-4 shadow-card"
    >
      <h2 id="whatsapp-instance-title" className="text-lg font-semibold text-text">
        {t('whatsapp.instanceSectionTitle')}
      </h2>
      <InstanceDetails
        items={[
          {
            label: t('whatsapp.instanceStatusLabel'),
            value: formatInstanceStatus(instanceStatus),
          },
          {
            label: t('whatsapp.phoneMaskedLabel'),
            value: status.phoneMasked ?? t('whatsapp.phoneMaskedNone'),
          },
        ]}
      />
      {!status.configured ? (
        <p className="text-sm text-text-muted">{t('whatsapp.notConfigured')}</p>
      ) : (
        instanceStatus !== 'connected' && (
          <ConnectForm busy={connect.isPending} onConnect={(r) => void handleConnect(r)} />
        )
      )}
      <ConnectionPanel started={started} connection={connection} />
      {live.isError && (
        <div role="alert" className="flex flex-col items-start gap-2 text-sm text-text">
          <p>{t('whatsapp.connectionError')}</p>
          <Button variant="secondary" onClick={() => void live.refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}
    </section>
  );
}
