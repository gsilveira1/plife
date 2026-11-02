import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  DEFAULT_WHATSAPP_BY_PLAN,
  Plan,
  TenantAccessRequest,
  UpdateTenantPlanRequest,
  UpdateTenantWhatsappRequest,
  type AdminTenant,
  type AdminTenantDetail,
  type AdminTenantWhatsappConfig,
} from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Input } from '../../components/Input.tsx';
import { Modal } from '../../components/Modal.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { useAuth } from '../../app/hooks.ts';
import { useSubmit } from '../auth/useSubmit.ts';
import type { FieldErrors } from '../auth/validation.ts';
import { formatDateTime } from '../../utils/dates.ts';
import { adminApi } from './api.ts';
import { FormError, LoadError, Select, TextArea } from './fields.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';

const PLAN_OPTIONS = Plan.options.map((p) => ({ value: p, label: p }));

/** Validates the reason of a plan change, WhatsApp override, or an access request; returns a pt-BR field error. */
export function reasonErrors(
  schema:
    | typeof UpdateTenantPlanRequest
    | typeof TenantAccessRequest
    | typeof UpdateTenantWhatsappRequest,
  input: unknown,
  min: number,
): FieldErrors {
  const parsed = schema.safeParse(input);
  if (parsed.success) return {};
  const errors: FieldErrors = {};
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0] ?? '');
    errors[field] =
      field === 'reason' ? t('adminConsole.reasonTooShort', { min }) : t('form.requiredField');
  }
  return errors;
}

function ChangePlanModal({
  tenant,
  onClose,
  onSaved,
}: {
  tenant: AdminTenant;
  onClose: () => void;
  onSaved: (detail: AdminTenantDetail) => void;
}) {
  const container = getContainer();
  const api = adminApi(container.http);
  const submit = useSubmit(container.telemetry, 'admin.tenant.plan');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);
  const [plan, setPlan] = useState<string>(tenant.plan);
  const [reason, setReason] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = { plan, reason };
    const errors = reasonErrors(UpdateTenantPlanRequest, input, 3);
    if (Object.keys(errors).length > 0) {
      await submit.run(async () => undefined, errors);
      return;
    }
    const body = UpdateTenantPlanRequest.parse(input);
    const ok = await submit.run(async () => {
      const detail = await api.updatePlan(tenant.id, body);
      onSaved(detail);
    });
    if (ok) {
      container.uiStore
        .getState()
        .pushToast(t('adminConsole.changePlanDone', { plan: body.plan }), 'success');
      onClose();
    }
  }

  return (
    <Modal open title={t('adminConsole.changePlanTitle', { name: tenant.name })} onClose={onClose}>
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <Select
          name="plan"
          label={t('adminConsole.plan')}
          options={PLAN_OPTIONS}
          value={plan}
          onChange={(e) => setPlan(e.target.value)}
          error={submit.fieldErrors['plan']}
        />
        <TextArea
          name="reason"
          label={t('adminConsole.reason')}
          hint={t('adminConsole.reasonHint')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
          error={submit.fieldErrors['reason']}
        />
        <FormError message={submit.formError} />
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={submit.busy}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function AccessModal({ tenant, onClose }: { tenant: AdminTenant; onClose: () => void }) {
  const container = getContainer();
  const api = adminApi(container.http);
  const submit = useSubmit(container.telemetry, 'admin.tenant.access');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);
  const [reason, setReason] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = reasonErrors(TenantAccessRequest, { reason }, 10);
    if (Object.keys(errors).length > 0) {
      await submit.run(async () => undefined, errors);
      return;
    }
    const body = TenantAccessRequest.parse({ reason });
    const ok = await submit.run(async () => {
      const access = await api.access(tenant.id, body);
      container.authStore.getState().enterImpersonation(access.accessToken, {
        tenantId: access.tenantId,
        tenantName: access.tenantName,
        reason: body.reason,
        expiresAt: access.expiresAt,
        auditId: access.auditId,
      });
    });
    if (ok) window.location.assign('/app/clients');
  }

  return (
    <Modal open title={t('adminConsole.accessTitle', { name: tenant.name })} onClose={onClose}>
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-text-muted">{t('adminConsole.accessBody')}</p>
        <TextArea
          name="reason"
          label={t('adminConsole.reason')}
          hint={t('adminConsole.reasonHint')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
          error={submit.fieldErrors['reason']}
        />
        <FormError message={submit.formError} />
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="danger" loading={submit.busy}>
            {t('adminConsole.accessAction')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ManageWhatsappModal({
  tenant,
  onClose,
  onSaved,
}: {
  tenant: AdminTenant;
  onClose: () => void;
  onSaved: (config: AdminTenantWhatsappConfig) => void;
}) {
  const container = getContainer();
  const api = adminApi(container.http);
  const submit = useSubmit(container.telemetry, 'admin.tenant.whatsapp');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);
  const initialMode =
    tenant.whatsappOverride === true
      ? 'enable'
      : tenant.whatsappOverride === false
        ? 'disable'
        : 'plan';
  const [overrideMode, setOverrideMode] = useState<'plan' | 'enable' | 'disable'>(initialMode);
  const [reason, setReason] = useState('');

  const options = [
    { value: 'plan', label: t('adminConsole.whatsappFollowPlan') },
    { value: 'enable', label: t('adminConsole.whatsappForceEnable') },
    { value: 'disable', label: t('adminConsole.whatsappForceDisable') },
  ];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const enabled = overrideMode === 'enable' ? true : overrideMode === 'disable' ? false : null;
    const input = { enabled, reason };
    const errors = reasonErrors(UpdateTenantWhatsappRequest, input, 3);
    if (Object.keys(errors).length > 0) {
      await submit.run(async () => undefined, errors);
      return;
    }
    const body = UpdateTenantWhatsappRequest.parse(input);
    const ok = await submit.run(async () => {
      const updated = await api.updateTenantWhatsapp(tenant.id, body);
      onSaved(updated);
    });
    if (ok) {
      container.uiStore.getState().pushToast(t('adminConsole.whatsappSaved'), 'success');
      onClose();
    }
  }

  return (
    <Modal
      open
      title={t('adminConsole.manageWhatsappTitle', { name: tenant.name })}
      onClose={onClose}
    >
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <Select
          name="overrideMode"
          label={t('adminConsole.whatsappOverrideLabel')}
          options={options}
          value={overrideMode}
          onChange={(e) => setOverrideMode(e.target.value as 'plan' | 'enable' | 'disable')}
        />
        <TextArea
          name="reason"
          label={t('adminConsole.reason')}
          hint={t('adminConsole.reasonHint')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
          error={submit.fieldErrors['reason']}
        />
        <FormError message={submit.formError} />
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={submit.busy}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function TenantDetailModal({
  tenant,
  onClose,
  onChangePlan,
  onManageWhatsapp,
  onAccess,
}: {
  tenant: AdminTenant;
  onClose: () => void;
  onChangePlan: () => void;
  onManageWhatsapp: () => void;
  onAccess: () => void;
}) {
  const api = adminApi(getContainer().http);
  const can = useAuth((s) => s.can);
  const detail = useQuery({
    queryKey: ['admin', 'tenant', tenant.id],
    queryFn: () => api.tenant(tenant.id),
  });
  const whatsappEnabled = tenant.whatsappEnabled ?? DEFAULT_WHATSAPP_BY_PLAN[tenant.plan];
  return (
    <Modal
      open
      title={t('adminConsole.tenantDetailTitle', { name: tenant.name })}
      onClose={onClose}
      footer={
        <>
          {can('platform:tenants:manage') && (
            <>
              <Button variant="secondary" onClick={onChangePlan}>
                {t('adminConsole.changePlan')}
              </Button>
              <Button variant="secondary" onClick={onManageWhatsapp}>
                {t('adminConsole.manageWhatsapp')}
              </Button>
            </>
          )}
          {can('platform:tenants:impersonate') && (
            <Button variant="danger" onClick={onAccess}>
              {t('adminConsole.accessWithReason')}
            </Button>
          )}
        </>
      }
    >
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <dt className="text-text-muted">{t('adminConsole.plan')}</dt>
        <dd className="font-semibold">{tenant.plan}</dd>
        <dt className="text-text-muted">{t('adminConsole.tenantWhatsapp')}</dt>
        <dd className="font-semibold">
          {whatsappEnabled ? t('adminConsole.whatsappActive') : t('adminConsole.whatsappInactive')}
        </dd>
        <dt className="text-text-muted">{t('adminConsole.tenantActiveClients')}</dt>
        <dd>{tenant.activeClients}</dd>
        <dt className="text-text-muted">{t('adminConsole.createdAt')}</dt>
        <dd>{formatDateTime(tenant.createdAt)}</dd>
      </dl>
      <h3 className="mt-4 text-sm font-semibold">{t('adminConsole.tenantMembers')}</h3>
      {detail.isPending && <Skeleton lines={2} />}
      {detail.isError && (
        <LoadError
          message={t('adminConsole.loadError')}
          onRetry={() => void detail.refetch()}
          retryLabel={t('common.retry')}
        />
      )}
      {detail.data && detail.data.members.length === 0 && (
        <p className="text-sm text-text-muted">{t('adminConsole.tenantNoMembers')}</p>
      )}
      {detail.data && detail.data.members.length > 0 && (
        <ul className="mt-2 flex flex-col gap-2">
          {detail.data.members.map((m) => (
            <li key={m.userId} className="rounded-card border border-border p-2 text-sm">
              <div className="font-medium">{m.name}</div>
              <div className="text-text-muted">{m.email}</div>
              <div>
                {t('adminConsole.tenantRoles')}: {m.roleKeys.join(', ')} ·{' '}
                {t('adminConsole.tenantMfa')}: {m.mfaEnabled ? t('common.yes') : t('common.no')}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/** Tenants list with search, plan filter, detail, plan change (RN37), and access with reason (RN05). */
export function TenantsPage() {
  const container = getContainer();
  const api = adminApi(container.http);
  const [q, setQ] = useState('');
  const [plan, setPlan] = useState('');
  const [applied, setApplied] = useState<{ q?: string; plan?: string }>({});
  const [selected, setSelected] = useState<AdminTenant | null>(null);
  const [mode, setMode] = useState<'detail' | 'plan' | 'whatsapp' | 'access' | null>(null);
  const tenants = useInfiniteQuery({
    queryKey: ['admin', 'tenants', applied],
    queryFn: ({ pageParam }) => api.tenants({ ...applied, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = tenants.data?.pages.flatMap((p) => p.items) ?? [];

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApplied({ q: q.trim() || undefined, plan: plan || undefined });
  }

  function open(tenant: AdminTenant, next: 'detail' | 'plan' | 'whatsapp' | 'access') {
    setSelected(tenant);
    setMode(next);
  }

  return (
    <>
      <PageHeader title={t('adminConsole.tenantsTitle')} />
      <form onSubmit={search} noValidate className="grid gap-3 sm:grid-cols-[1fr_200px_auto]">
        <Input
          name="q"
          type="search"
          label={t('adminConsole.search')}
          placeholder={t('adminConsole.searchPlaceholder')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select
          name="plan"
          label={t('adminConsole.plan')}
          options={PLAN_OPTIONS}
          emptyLabel={t('adminConsole.allPlans')}
          value={plan}
          onChange={(e) => setPlan(e.target.value)}
        />
        <div className="flex items-end">
          <Button type="submit" variant="secondary" block>
            {t('adminConsole.search')}
          </Button>
        </div>
      </form>
      <div className="mt-4">
        {tenants.isPending && <Skeleton lines={5} />}
        {tenants.isError && (
          <LoadError
            message={t('adminConsole.loadError')}
            onRetry={() => void tenants.refetch()}
            retryLabel={t('common.retry')}
          />
        )}
        {tenants.data && items.length === 0 && (
          <EmptyState
            title={t('adminConsole.tenantsEmpty')}
            body={t('adminConsole.tenantsEmptyBody')}
          />
        )}
        {items.length > 0 && (
          <ul className="flex flex-col gap-2">
            {items.map((tenant) => (
              <li
                key={tenant.id}
                className="flex flex-wrap items-center gap-3 rounded-card border border-border bg-surface-raised p-3"
              >
                <div className="flex-1">
                  <div className="font-semibold">{tenant.name}</div>
                  <div className="text-sm text-text-muted">
                    {t('adminConsole.plan')}: {tenant.plan} ·{' '}
                    {t('adminConsole.tenantActiveClients')}: {tenant.activeClients} ·{' '}
                    {t('adminConsole.tenantMembers')}: {tenant.memberCount}
                  </div>
                </div>
                <Button variant="secondary" onClick={() => open(tenant, 'detail')}>
                  {t('adminConsole.details')}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {tenants.hasNextPage && (
          <div className="mt-3">
            <Button
              variant="secondary"
              loading={tenants.isFetchingNextPage}
              onClick={() => void tenants.fetchNextPage()}
            >
              {t('adminConsole.loadMore')}
            </Button>
          </div>
        )}
      </div>
      {selected && mode === 'detail' && (
        <TenantDetailModal
          tenant={selected}
          onClose={() => setMode(null)}
          onChangePlan={() => setMode('plan')}
          onManageWhatsapp={() => setMode('whatsapp')}
          onAccess={() => setMode('access')}
        />
      )}
      {selected && mode === 'plan' && (
        <ChangePlanModal
          tenant={selected}
          onClose={() => setMode('detail')}
          onSaved={(detail) => {
            setSelected({ ...selected, plan: detail.plan });
            void container.queryClient.invalidateQueries({ queryKey: ['admin', 'tenants'] });
            container.queryClient.setQueryData(['admin', 'tenant', detail.id], detail);
          }}
        />
      )}
      {selected && mode === 'whatsapp' && (
        <ManageWhatsappModal
          tenant={selected}
          onClose={() => setMode('detail')}
          onSaved={(whatsappConfig) => {
            setSelected({
              ...selected,
              whatsappEnabled: whatsappConfig.enabled,
              whatsappOverride: whatsappConfig.override,
            });
            void container.queryClient.invalidateQueries({ queryKey: ['admin', 'tenants'] });
          }}
        />
      )}
      {selected && mode === 'access' && (
        <AccessModal tenant={selected} onClose={() => setMode('detail')} />
      )}
    </>
  );
}
