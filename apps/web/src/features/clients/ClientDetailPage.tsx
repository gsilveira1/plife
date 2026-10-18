import { useState } from 'react';
import type { Permission } from '@personallife/authz';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { modalityLabel, statusLabel } from './labels.ts';
import type { ClientSection, ClientsNav } from './nav.ts';
import { useClient } from './queries.ts';
import { Tabs } from './Tabs.tsx';
import { DataTab } from './tabs/DataTab.tsx';
import { EntitlementsTab } from './tabs/EntitlementsTab.tsx';
import { LgpdTab } from './tabs/LgpdTab.tsx';
import { LinkPinTab } from './tabs/LinkPinTab.tsx';
import { ModalityTab } from './tabs/ModalityTab.tsx';
import { ServicePlanTab } from './tabs/ServicePlanTab.tsx';

const SECTIONS: { key: ClientSection; permission: Permission }[] = [
  { key: 'sheets', permission: 'sheet:read' },
  { key: 'sessions', permission: 'training-log:read' },
  { key: 'progress', permission: 'training-log:read' },
  { key: 'anamneses', permission: 'anamnesis:read' },
  { key: 'assessments', permission: 'assessment:read' },
];

export type ClientTab = 'data' | 'modality' | 'plan' | 'entitlements' | 'link' | 'lgpd';

export interface ClientDetailPageProps {
  container: Container;
  nav: ClientsNav;
  clientId: string;
  initialTab?: ClientTab;
  /** Href of the page that creates a service plan (the "Plano" tab links to it). */
  newServicePlanHref?: string;
}

/**
 * `/app/clients/:id`: header with the badges and the tabs. Only the active tab is mounted. The "Plano" tab
 * (section 16.1) needs `service-plan:read`.
 */
export function ClientDetailPage({
  container,
  nav,
  clientId,
  initialTab = 'data',
  newServicePlanHref = '/app/service-plans/new',
}: ClientDetailPageProps) {
  const client = useClient(container, clientId);
  const [tab, setTab] = useState<ClientTab>(initialTab);
  const back = (
    <a
      href={nav.listHref}
      onClick={(e) => {
        e.preventDefault();
        nav.toList();
      }}
      aria-label={t('clients.backToList')}
      className="text-xl text-text"
    >
      ←
    </a>
  );

  if (client.isPending) {
    return (
      <>
        <PageHeader title={t('clients.detailTitle')} leading={back} />
        <Skeleton lines={6} />
      </>
    );
  }
  if (client.isError) {
    return (
      <>
        <PageHeader title={t('clients.detailTitle')} leading={back} />
        <EmptyState
          title={
            isHttpError(client.error, 'NOT_FOUND') ? t('clients.notFound') : t('clients.loadError')
          }
          body={isHttpError(client.error) ? tError(client.error.code) : t('common.networkError')}
        />
      </>
    );
  }
  const data = client.data;
  const can = container.authStore.getState().can;
  const sections = SECTIONS.filter((s) => can(s.permission)).map((s) => s.key);
  const subtitle = [modalityLabel(data.modality), statusLabel(data.status)]
    .concat(data.hasPin ? [] : [t('clients.noPin')])
    .concat(data.medicalClearanceAlert ? [t('clients.medicalAlert')] : [])
    .join(' · ');
  return (
    <>
      <PageHeader title={data.name} subtitle={subtitle} leading={back} />
      <nav aria-label={t('clients.sections.label')} className="mb-4">
        <ul className="flex flex-wrap gap-2">
          {sections.map((section) => (
            <li key={section}>
              <a
                href={nav.sectionHref(clientId, section)}
                onClick={(e) => {
                  e.preventDefault();
                  nav.toSection(clientId, section);
                }}
                className="inline-flex min-h-12 items-center rounded-card border border-border bg-surface-raised px-3 text-sm font-medium text-primary"
              >
                {t(`clients.sections.${section}`)}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <Tabs
        label={t('clients.tabs.label')}
        active={tab}
        onChange={setTab}
        items={[
          { key: 'data', label: t('clients.tabs.data') },
          { key: 'modality', label: t('clients.tabs.modality') },
          ...(can('service-plan:read')
            ? [{ key: 'plan' as const, label: t('clients.tabs.plan') }]
            : []),
          { key: 'entitlements', label: t('clients.tabs.entitlements') },
          { key: 'link', label: t('clients.tabs.link') },
          { key: 'lgpd', label: t('clients.tabs.lgpd') },
        ]}
      >
        {tab === 'data' && (
          <DataTab container={container} client={data} onEdit={() => nav.toEdit(clientId)} />
        )}
        {tab === 'modality' && <ModalityTab container={container} client={data} />}
        {tab === 'plan' && can('service-plan:read') && (
          <ServicePlanTab container={container} client={data} newPlanHref={newServicePlanHref} />
        )}
        {tab === 'entitlements' && <EntitlementsTab container={container} client={data} />}
        {tab === 'link' && <LinkPinTab container={container} client={data} />}
        {tab === 'lgpd' && <LgpdTab container={container} client={data} onDeleted={nav.toList} />}
      </Tabs>
    </>
  );
}
