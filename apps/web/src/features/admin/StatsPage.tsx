import { useQuery } from '@tanstack/react-query';
import { Plan } from '@personallife/contracts';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { adminApi } from './api.ts';
import { LoadError } from './fields.tsx';

function Card({ title, value }: { title: string; value: string | number }) {
  return (
    <div className="flex flex-col gap-1 rounded-card border border-border bg-surface-raised p-4 shadow-card">
      <span className="text-sm text-text-muted">{title}</span>
      <span className="text-3xl font-bold text-text">{value}</span>
    </div>
  );
}

/** Operations overview: tenants by plan, users, active clients, sessions in the last 24 h. */
export function StatsPage() {
  const api = adminApi(getContainer().http);
  const stats = useQuery({ queryKey: ['admin', 'stats'], queryFn: api.stats });
  return (
    <>
      <PageHeader title={t('adminConsole.statsTitle')} subtitle={t('adminConsole.statsSubtitle')} />
      {stats.isPending && <Skeleton lines={4} />}
      {stats.isError && (
        <LoadError
          message={t('adminConsole.loadError')}
          onRetry={() => void stats.refetch()}
          retryLabel={t('common.retry')}
        />
      )}
      {stats.data && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Card title={t('adminConsole.statsUsers')} value={stats.data.users} />
          <Card title={t('adminConsole.statsActiveClients')} value={stats.data.activeClients} />
          <Card title={t('adminConsole.statsSessions24h')} value={stats.data.sessionsLast24h} />
          <section
            aria-label={t('adminConsole.statsTenants')}
            className="rounded-card border border-border bg-surface-raised p-4 shadow-card sm:col-span-2 lg:col-span-3"
          >
            <h2 className="text-sm text-text-muted">{t('adminConsole.statsTenants')}</h2>
            <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Plan.options.map((plan) => (
                <div key={plan} className="flex flex-col">
                  <dt className="text-xs font-medium text-text-muted">{plan}</dt>
                  <dd className="text-2xl font-bold text-text">{stats.data.tenantsByPlan[plan]}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      )}
    </>
  );
}
