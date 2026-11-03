import type { ClientSummary } from '@personallife/contracts';
import type { MouseEvent } from 'react';
import { t } from '../../i18n/index.ts';
import { modalityLabel, statusLabel } from './labels.ts';

export interface ClientCardProps {
  client: ClientSummary;
  href: string;
  onOpen: (id: string) => void;
}

/** One client of the list: name, modality badge, status, and the warnings (no PIN, medical alert). */
export function ClientCard({ client, href, onOpen }: ClientCardProps) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    onOpen(client.id);
  }
  return (
    <li>
      <a
        href={href}
        onClick={handleClick}
        aria-label={t('clients.openClient', { name: client.name })}
        className="flex min-h-16 items-center justify-between gap-3 rounded-card border border-border bg-surface-raised px-4 py-3 shadow-card"
      >
        <div className="flex min-w-0 flex-col gap-1">
          <span className="truncate text-base font-semibold text-text">{client.name}</span>
          <span className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-card bg-primary-soft px-2 py-0.5 font-medium text-primary-soft-fg">
              {modalityLabel(client.modality)}
            </span>
            {client.status === 'INACTIVE' && (
              <span className="rounded-card bg-surface-sunken px-2 py-0.5 font-medium text-text-muted">
                {statusLabel(client.status)}
              </span>
            )}
            {client.paymentStatus === 'OVERDUE' && (
              <span
                className="rounded-card bg-danger-soft px-2 py-0.5 font-medium text-danger-soft-fg"
                title={t('clients.paymentStatusOverdueHint')}
              >
                {t('clients.paymentStatus_OVERDUE')}
              </span>
            )}
            {!client.hasPin && (
              <span
                className="rounded-card bg-warning px-2 py-0.5 font-medium text-warning-fg"
                title={t('clients.noPinHint')}
              >
                {t('clients.noPin')}
              </span>
            )}
            {client.medicalClearanceAlert && (
              <span
                className="rounded-card bg-danger-soft px-2 py-0.5 font-medium text-danger-soft-fg"
                title={t('clients.medicalAlertHint')}
              >
                {t('clients.medicalAlert')}
              </span>
            )}
          </span>
        </div>
        <span className="shrink-0 text-xs text-text-muted">
          {client.activeSheetId ? t('clients.activeSheet') : t('clients.noActiveSheet')}
        </span>
      </a>
    </li>
  );
}
