import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { ClientForm } from './ClientForm.tsx';
import type { ClientsNav } from './nav.ts';
import { useClient, useUpdateClient } from './queries.ts';

export interface ClientEditPageProps {
  container: Container;
  nav: ClientsNav;
  clientId: string;
}

/** `/app/clients/:id/edit`. */
export function ClientEditPage({ container, nav, clientId }: ClientEditPageProps) {
  const client = useClient(container, clientId);
  const update = useUpdateClient(container, clientId);
  const back = (
    <a
      href={nav.detailHref(clientId)}
      onClick={(e) => {
        e.preventDefault();
        nav.toDetail(clientId);
      }}
      aria-label={t('common.back')}
      className="text-xl text-text"
    >
      ←
    </a>
  );
  if (client.isPending) {
    return (
      <>
        <PageHeader title={t('clients.editTitle')} leading={back} />
        <Skeleton lines={6} />
      </>
    );
  }
  if (client.isError) {
    return (
      <>
        <PageHeader title={t('clients.editTitle')} leading={back} />
        <EmptyState
          title={
            isHttpError(client.error, 'NOT_FOUND') ? t('clients.notFound') : t('clients.loadError')
          }
          body={isHttpError(client.error) ? tError(client.error.code) : t('common.networkError')}
        />
      </>
    );
  }
  return (
    <>
      <PageHeader title={t('clients.editTitle')} subtitle={client.data.name} leading={back} />
      <ClientForm
        mode="edit"
        telemetry={container.telemetry}
        client={client.data}
        onCancel={() => nav.toDetail(clientId)}
        onSubmit={async (data) => {
          await update.mutateAsync(data);
          container.uiStore.getState().pushToast(t('clients.form.updated'), 'success');
          nav.toDetail(clientId);
        }}
      />
    </>
  );
}
