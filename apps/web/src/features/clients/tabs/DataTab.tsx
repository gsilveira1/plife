import type { Client } from '@personallife/contracts';
import { Button } from '../../../components/Button.tsx';
import { t, tError } from '../../../i18n/index.ts';
import type { Container } from '../../../services/container.ts';
import { isHttpError } from '../../../services/http.ts';
import {
  formatDate,
  formatDateTime,
  paymentStatusLabel,
  sexLabel,
  statusLabel,
} from '../labels.ts';
import { PlanLimitNotice } from '../PlanLimitNotice.tsx';
import { useUpdateClient } from '../queries.ts';

export interface DataTabProps {
  container: Container;
  client: Client;
  onEdit: () => void;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 py-2">
      <dt className="text-xs font-medium uppercase text-text-muted">{label}</dt>
      <dd className="text-base text-text">{value}</dd>
    </div>
  );
}

/** Personal data of the client and the activate/inactivate action (RN36 on reactivation). */
export function DataTab({ container, client, onEdit }: DataTabProps) {
  const update = useUpdateClient(container, client.id);
  const nextStatus = client.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
  const planLimit = isHttpError(update.error, 'PLAN_LIMIT_REACHED') ? update.error : null;

  async function toggleStatus() {
    try {
      await update.mutateAsync({ status: nextStatus, version: client.version });
      container.uiStore.getState().pushToast(t('clients.data.statusChanged'), 'success');
    } catch (error) {
      if (!isHttpError(error, 'PLAN_LIMIT_REACHED')) {
        container.uiStore
          .getState()
          .pushToast(isHttpError(error) ? tError(error.code) : t('common.unknownError'), 'error');
        if (!isHttpError(error)) container.telemetry.trackError(error, { component: 'DataTab' });
      }
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid gap-x-6 sm:grid-cols-2">
        <Row label={t('clients.data.status')} value={statusLabel(client.status)} />
        <Row
          label={t('clients.data.paymentStatus')}
          value={paymentStatusLabel(client.paymentStatus)}
        />
        <Row
          label={t('clients.data.phone')}
          value={client.phone ?? t('clients.data.notInformed')}
        />
        <Row label={t('clients.data.birthDate')} value={formatDate(client.birthDate)} />
        <Row label={t('clients.data.sex')} value={sexLabel(client.sex)} />
        <Row label={t('clients.data.goal')} value={client.goal ?? t('clients.data.notInformed')} />
        <Row label={t('clients.data.createdAt')} value={formatDateTime(client.createdAt)} />
        <Row
          label={t('clients.data.consentAt')}
          value={client.consentAt ? formatDateTime(client.consentAt) : t('clients.data.noConsent')}
        />
      </dl>
      {planLimit && <PlanLimitNotice problem={planLimit} />}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button variant="secondary" onClick={onEdit}>
          {t('clients.editAction')}
        </Button>
        <Button
          variant={client.status === 'ACTIVE' ? 'danger' : 'primary'}
          loading={update.isPending}
          onClick={() => void toggleStatus()}
        >
          {client.status === 'ACTIVE' ? t('clients.data.inactivate') : t('clients.data.activate')}
        </Button>
      </div>
      <p className="text-sm text-text-muted">{t('clients.data.inactivateHint')}</p>
    </div>
  );
}
