import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { dashboardQueryKey, fetchDashboard } from './api.ts';
import { sessionsPath } from './paths.ts';
import { useReportError } from './useReportError.ts';

const dayFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' });

function StatCard({ label, value, footer }: { label: string; value: string; footer?: ReactNode }) {
  return (
    <li className="flex flex-col gap-1 rounded-card border border-border bg-surface-raised p-4 shadow-card">
      <p className="text-sm text-text-muted">{label}</p>
      <p className="text-3xl font-bold text-text">{value}</p>
      {footer}
    </li>
  );
}

export interface DashboardPageProps {
  container: Container;
}

/** Trainer dashboard (phase 5): counts of the clients and the sessions, and the inactive clients. */
export function DashboardPage({ container }: DashboardPageProps) {
  const dashboard = useQuery({
    queryKey: dashboardQueryKey,
    queryFn: () => fetchDashboard(container.http),
  });

  useReportError(container, dashboard.error, 'DashboardPage');

  return (
    <>
      <PageHeader title={t('training.dashboardTitle')} subtitle={t('training.dashboardSubtitle')} />
      {dashboard.isPending && <Skeleton lines={6} />}
      {dashboard.isError && (
        <EmptyState
          title={
            isHttpError(dashboard.error) ? tError(dashboard.error.code) : t('common.networkError')
          }
          action={
            <Button variant="secondary" onClick={() => void dashboard.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      )}
      {dashboard.data && (
        <div className="flex flex-col gap-6">
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard
              label={t('training.cardActiveClients')}
              value={
                dashboard.data.planLimit === null
                  ? String(dashboard.data.activeClients)
                  : t('training.cardActiveClientsOfLimit', {
                      count: dashboard.data.activeClients,
                      limit: dashboard.data.planLimit,
                    })
              }
            />
            <StatCard
              label={t('training.cardInactiveClients')}
              value={String(dashboard.data.inactiveClients)}
            />
            <StatCard
              label={t('training.cardSessions7Days')}
              value={String(dashboard.data.sessionsLast7Days)}
            />
            <StatCard
              label={t('training.cardPendingAnamneses')}
              value={String(dashboard.data.pendingAnamneses)}
            />
            <StatCard
              label={t('training.cardWithoutSheet')}
              value={String(dashboard.data.clientsWithoutActiveSheet)}
              footer={
                dashboard.data.clientsWithoutActiveSheet > 0 ? (
                  <Link to="/clients" className="text-sm text-primary underline">
                    {t('training.cardWithoutSheetLink')}
                  </Link>
                ) : undefined
              }
            />
          </ul>
          <section aria-labelledby="inactive-title" className="flex flex-col gap-3">
            <h2 id="inactive-title" className="text-xl font-bold text-text">
              {t('training.inactiveTitle')}
            </h2>
            {dashboard.data.clientsInactiveFor14Days.length === 0 ? (
              <p className="text-text-muted">{t('training.inactiveEmpty')}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {dashboard.data.clientsInactiveFor14Days.map((client) => (
                  <li
                    key={client.clientId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-surface-raised p-3"
                  >
                    <div>
                      <p className="font-semibold text-text">{client.name}</p>
                      <p className="text-sm text-text-muted">
                        {client.lastSessionAt === null
                          ? t('training.inactiveNever')
                          : t('training.inactiveLast', {
                              date: dayFormat.format(new Date(client.lastSessionAt)),
                            })}
                      </p>
                    </div>
                    <Link
                      to={sessionsPath(client.clientId)}
                      className="text-sm text-primary underline"
                      aria-label={`${t('training.inactiveOpenHistory')}: ${client.name}`}
                    >
                      {t('training.inactiveOpenHistory')}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}
