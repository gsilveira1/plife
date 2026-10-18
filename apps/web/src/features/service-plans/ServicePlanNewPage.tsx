import { useRef } from 'react';
import { PageHeader } from '../../components/PageHeader.tsx';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { BackLink } from './BackLink.tsx';
import type { ServicePlansNav } from './nav.ts';
import { useCreateServicePlan } from './queries.ts';
import { ServicePlanForm } from './ServicePlanForm.tsx';

export interface ServicePlanNewPageProps {
  container: Container;
  nav: ServicePlansNav;
}

/** `/app/service-plans/new`. One idempotency key per mounted form: a retry creates one plan. */
export function ServicePlanNewPage({ container, nav }: ServicePlanNewPageProps) {
  const create = useCreateServicePlan(container);
  const idempotencyKey = useRef(crypto.randomUUID());
  return (
    <>
      <PageHeader title={t('servicePlans.newTitle')} leading={<BackLink nav={nav} />} />
      <ServicePlanForm
        mode="create"
        telemetry={container.telemetry}
        onCancel={nav.toList}
        onSubmit={async (data) => {
          await create.mutateAsync({ body: data, idempotencyKey: idempotencyKey.current });
          container.uiStore.getState().pushToast(t('servicePlans.form.created'), 'success');
          nav.toList();
        }}
      />
    </>
  );
}
