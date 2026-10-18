import type { ServicePlan } from '@personallife/contracts';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Modal } from '../../components/Modal.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { BackLink } from './BackLink.tsx';
import type { ServicePlansNav } from './nav.ts';
import { useDeleteServicePlan, useServicePlan, useUpdateServicePlan } from './queries.ts';
import { ServicePlanForm } from './ServicePlanForm.tsx';

export interface ServicePlanEditPageProps {
  container: Container;
  nav: ServicePlansNav;
  planId: string;
}

/** `/app/service-plans/:id/edit`: the form, the active state (deactivate), and the delete (RN46). */
export function ServicePlanEditPage({ container, nav, planId }: ServicePlanEditPageProps) {
  const plan = useServicePlan(container, planId);
  const update = useUpdateServicePlan(container, planId);
  const header = (subtitle?: string) => (
    <PageHeader
      title={t('servicePlans.editTitle')}
      subtitle={subtitle}
      leading={<BackLink nav={nav} />}
    />
  );

  if (plan.isPending) {
    return (
      <>
        {header()}
        <Skeleton lines={6} />
      </>
    );
  }
  if (plan.isError) {
    return (
      <>
        {header()}
        <EmptyState
          title={
            isHttpError(plan.error, 'NOT_FOUND')
              ? t('servicePlans.notFound')
              : t('servicePlans.loadError')
          }
          body={isHttpError(plan.error) ? tError(plan.error.code) : t('common.networkError')}
        />
      </>
    );
  }
  return (
    <>
      {header(plan.data.name)}
      <div className="flex flex-col gap-8">
        <ServicePlanForm
          // A new version remounts the uncontrolled inputs with the saved values.
          key={plan.data.version}
          mode="edit"
          telemetry={container.telemetry}
          plan={plan.data}
          onCancel={nav.toList}
          onSubmit={async (data) => {
            // Only `version`: nothing changed, so no request (no new version and no audit row).
            if (Object.keys(data).length > 1) await update.mutateAsync(data);
            container.uiStore.getState().pushToast(t('servicePlans.form.updated'), 'success');
            nav.toList();
          }}
        />
        <StatusSection container={container} plan={plan.data} />
        <DeleteSection container={container} plan={plan.data} onDeleted={nav.toList} />
      </div>
    </>
  );
}

function useReport(container: Container) {
  return (error: unknown, component: string) => {
    container.uiStore
      .getState()
      .pushToast(isHttpError(error) ? tError(error.code) : t('common.unknownError'), 'error');
    if (!isHttpError(error) || error.status >= 500)
      container.telemetry.trackError(error, { component });
  };
}

/** RN46: deactivate a plan (it stays in the history) or reactivate it. */
function StatusSection({ container, plan }: { container: Container; plan: ServicePlan }) {
  const update = useUpdateServicePlan(container, plan.id);
  const report = useReport(container);
  async function toggle() {
    try {
      await update.mutateAsync({ version: plan.version, active: !plan.active });
      container.uiStore
        .getState()
        .pushToast(
          plan.active ? t('servicePlans.status.deactivated') : t('servicePlans.status.reactivated'),
          'success',
        );
    } catch (error) {
      report(error, 'ServicePlanEditPage.status');
    }
  }
  return (
    <section
      aria-labelledby="service-plan-status-title"
      className="flex max-w-xl flex-col gap-2 rounded-card border border-border bg-surface-raised p-4"
    >
      <h2 id="service-plan-status-title" className="font-semibold text-text">
        {t('servicePlans.status.title')}
      </h2>
      <p className="text-sm text-text-muted">
        {plan.active ? t('servicePlans.status.activeBody') : t('servicePlans.status.inactiveBody')}
      </p>
      <div>
        <Button variant="secondary" loading={update.isPending} onClick={() => void toggle()}>
          {plan.active ? t('servicePlans.status.deactivate') : t('servicePlans.status.reactivate')}
        </Button>
      </div>
    </section>
  );
}

/** RN46: delete with confirmation. A plan that a client uses or used answers 409 `SERVICE_PLAN_IN_USE`. */
function DeleteSection({
  container,
  plan,
  onDeleted,
}: {
  container: Container;
  plan: ServicePlan;
  onDeleted: () => void;
}) {
  const remove = useDeleteServicePlan(container, plan.id);
  const report = useReport(container);
  const [open, setOpen] = useState(false);
  const [inUse, setInUse] = useState(false);
  async function handleDelete() {
    try {
      await remove.mutateAsync();
      setOpen(false);
      container.uiStore.getState().pushToast(t('servicePlans.delete.deleted'), 'success');
      onDeleted();
    } catch (error) {
      setOpen(false);
      if (isHttpError(error, 'SERVICE_PLAN_IN_USE')) setInUse(true);
      else report(error, 'ServicePlanEditPage.delete');
    }
  }
  return (
    <section
      aria-labelledby="service-plan-delete-title"
      className="flex max-w-xl flex-col gap-2 rounded-card border border-danger bg-surface-raised p-4"
    >
      <h2 id="service-plan-delete-title" className="font-semibold text-text">
        {t('servicePlans.delete.title')}
      </h2>
      <p className="text-sm text-text-muted">{t('servicePlans.delete.body')}</p>
      {inUse && (
        <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
          {t('servicePlans.delete.inUse')}
        </p>
      )}
      <div>
        <Button variant="danger" onClick={() => setOpen(true)}>
          {t('servicePlans.delete.action')}
        </Button>
      </div>
      <Modal
        open={open}
        title={t('servicePlans.delete.confirmTitle', { name: plan.name })}
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              loadingLabel={t('servicePlans.delete.deleting')}
              onClick={() => void handleDelete()}
            >
              {t('servicePlans.delete.confirmAction')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-text">{t('servicePlans.delete.confirmBody')}</p>
      </Modal>
    </section>
  );
}
