import type { SheetStatus, SheetSummary } from '@personallife/contracts';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import { isHttpError } from '../../services/http.ts';
import { useAuth } from '../../app/hooks.ts';
import { Select } from '../exercises/Select.tsx';
import { useAllSheets, useClients } from './api.ts';
import { SheetStatusBadge } from './SheetStatusBadge.tsx';

const STATUSES: SheetStatus[] = ['ACTIVE', 'DRAFT', 'ARCHIVED'];

/** `/sheets`: every sheet of the trainer, grouped by client, with a status filter. */
export function SheetsPage() {
  const [status, setStatus] = useState<SheetStatus | ''>('');
  const sheets = useAllSheets(status === '' ? undefined : status);
  const clients = useClients();
  const canWrite = useAuth((s) => s.can('sheet:write'));
  const nameOf = (clientId: string) =>
    clients.data?.items.find((c) => c.id === clientId)?.name ?? t('sheets.list.clientUnknown');

  const groups = new Map<string, SheetSummary[]>();
  for (const sheet of sheets.data?.items ?? []) {
    const list = groups.get(sheet.clientId) ?? [];
    list.push(sheet);
    groups.set(sheet.clientId, list);
  }

  return (
    <>
      <PageHeader
        title={t('sheets.list.title')}
        subtitle={t('sheets.list.subtitle')}
        actions={
          canWrite ? (
            <Link
              to="/sheets/new"
              className="inline-flex min-h-11 items-center justify-center rounded-card bg-primary px-4 font-semibold text-primary-fg"
            >
              {t('sheets.list.newAction')}
            </Link>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-4">
        <Select
          label={t('sheets.list.filterStatus')}
          emptyLabel={t('sheets.list.filterAll')}
          options={STATUSES.map((s) => ({ value: s, label: t(`sheets.status.${s}`) }))}
          value={status}
          onChange={(e) => setStatus(e.target.value as SheetStatus | '')}
          className="max-w-xs"
        />
        {sheets.isPending && <Skeleton lines={6} />}
        {sheets.isError && (
          <EmptyState
            title={isHttpError(sheets.error) ? tError(sheets.error.code) : t('common.networkError')}
            action={
              <Button variant="secondary" onClick={() => void sheets.refetch()}>
                {t('common.retry')}
              </Button>
            }
          />
        )}
        {sheets.data && groups.size === 0 && (
          <EmptyState title={t('sheets.list.emptyTitle')} body={t('sheets.list.emptyBody')} />
        )}
        {[...groups.entries()].map(([clientId, list]) => (
          <section
            key={clientId}
            aria-labelledby={`client-${clientId}`}
            className="flex flex-col gap-2"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2 id={`client-${clientId}`} className="text-lg font-semibold text-text">
                {nameOf(clientId)}
              </h2>
              <Link
                to="/clients/$clientId/sheets"
                params={{ clientId }}
                className="text-sm font-medium text-primary underline"
              >
                {t('sheets.list.seeClient')}
              </Link>
            </div>
            <SheetCards sheets={list} />
          </section>
        ))}
      </div>
    </>
  );
}

export function SheetCards({ sheets }: { sheets: SheetSummary[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {sheets.map((sheet) => (
        <li key={sheet.id}>
          <Link
            to="/sheets/$sheetId"
            params={{ sheetId: sheet.id }}
            className="flex min-h-14 items-center justify-between gap-3 rounded-card border border-border bg-surface-raised px-4 py-2 hover:bg-surface-sunken"
          >
            <span className="flex flex-col">
              <span className="font-medium text-text">{sheet.name}</span>
              <span className="text-xs text-text-muted">
                {t('sheets.list.workoutCount', { count: sheet.workoutCount })}
              </span>
            </span>
            <SheetStatusBadge status={sheet.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
