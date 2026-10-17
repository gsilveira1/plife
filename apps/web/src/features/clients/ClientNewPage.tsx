import { useRef } from 'react';
import { PageHeader } from '../../components/PageHeader.tsx';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { ClientForm } from './ClientForm.tsx';
import type { ClientsNav } from './nav.ts';
import { useCreateClient } from './queries.ts';

export interface ClientNewPageProps {
  container: Container;
  nav: ClientsNav;
}

/** `/app/clients/new`. One idempotency key per mounted form: a retry after a timeout creates one client. */
export function ClientNewPage({ container, nav }: ClientNewPageProps) {
  const create = useCreateClient(container);
  const idempotencyKey = useRef(crypto.randomUUID());
  return (
    <>
      <PageHeader
        title={t('clients.newTitle')}
        leading={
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
        }
      />
      <ClientForm
        mode="create"
        telemetry={container.telemetry}
        onCancel={nav.toList}
        onSubmit={async (data) => {
          const client = await create.mutateAsync({
            body: data,
            idempotencyKey: idempotencyKey.current,
          });
          container.uiStore.getState().pushToast(t('clients.form.created'), 'success');
          nav.toDetail(client.id);
        }}
      />
    </>
  );
}
