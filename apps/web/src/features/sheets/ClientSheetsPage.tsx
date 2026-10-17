import { Link } from '@tanstack/react-router';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import { isHttpError } from '../../services/http.ts';
import { useAuth } from '../../app/hooks.ts';
import { useClients, useClientSheets } from './api.ts';
import { SheetCards } from './SheetsPage.tsx';

/** `/clients/:clientId/sheets`: the active sheet, the drafts, and the read-only history (RN09). */
export function ClientSheetsPage({ clientId }: { clientId: string }) {
  const sheets = useClientSheets(clientId);
  const clients = useClients();
  const canWrite = useAuth((s) => s.can('sheet:write'));
  const clientName = clients.data?.items.find((c) => c.id === clientId)?.name;
  const items = sheets.data?.items ?? [];
  const active = items.filter((s) => s.status === 'ACTIVE');
  const drafts = items.filter((s) => s.status === 'DRAFT');
  const archived = items.filter((s) => s.status === 'ARCHIVED');

  return (
    <>
      <PageHeader
        title={t('sheets.client.title')}
        subtitle={clientName}
        leading={
          <Link to="/sheets" className="text-sm font-medium text-primary underline">
            {t('sheets.client.backToList')}
          </Link>
        }
        actions={
          canWrite ? (
            <Link
              to="/sheets/new"
              search={{ clientId }}
              className="inline-flex min-h-11 items-center justify-center rounded-card bg-primary px-4 font-semibold text-primary-fg"
            >
              {t('sheets.list.newAction')}
            </Link>
          ) : undefined
        }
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
      {sheets.data && (
        <div className="flex flex-col gap-6">
          <section aria-labelledby="active-section" className="flex flex-col gap-2">
            <h2 id="active-section" className="text-lg font-semibold">
              {t('sheets.client.activeSection')}
            </h2>
            {active.length === 0 ? (
              <EmptyState
                title={t('sheets.client.noActiveTitle')}
                body={t('sheets.client.noActiveBody')}
              />
            ) : (
              <SheetCards sheets={active} />
            )}
          </section>
          <section aria-labelledby="drafts-section" className="flex flex-col gap-2">
            <h2 id="drafts-section" className="text-lg font-semibold">
              {t('sheets.client.draftsSection')}
            </h2>
            {drafts.length === 0 ? (
              <p className="text-sm text-text-muted">{t('sheets.client.noDrafts')}</p>
            ) : (
              <SheetCards sheets={drafts} />
            )}
          </section>
          <section aria-labelledby="archived-section" className="flex flex-col gap-2">
            <h2 id="archived-section" className="text-lg font-semibold">
              {t('sheets.client.archivedSection')}
            </h2>
            {archived.length === 0 ? (
              <p className="text-sm text-text-muted">{t('sheets.client.noArchived')}</p>
            ) : (
              <SheetCards sheets={archived} />
            )}
          </section>
        </div>
      )}
    </>
  );
}
