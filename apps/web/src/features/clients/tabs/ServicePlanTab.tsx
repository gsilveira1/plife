import type { Client, ClientServicePlan, ServicePlan } from '@personallife/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Modal } from '../../../components/Modal.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { focusProgrammatically, useFocusFirstInvalid } from '../../../components/focus.ts';
import { t, tError } from '../../../i18n/index.ts';
import type { Container } from '../../../services/container.ts';
import { isHttpError } from '../../../services/http.ts';
import {
  REQUIRED_LABEL,
  formatPlanDate,
  priceLabel,
  todayInPlanZone,
} from '../../service-plans/format.ts';
import {
  useActiveServicePlans,
  useAssignClientServicePlan,
  useClientServicePlan,
  useEndClientServicePlan,
} from '../../service-plans/queries.ts';
import { validateAssignment } from '../../service-plans/validation.ts';
import { useFormSubmit } from '../useFormSubmit.ts';
import { useHydrated } from '../useHydrated.ts';

export interface ServicePlanTabProps {
  container: Container;
  client: Client;
  /** Href of the page that creates a plan (shown when the tenant has no active plan). */
  newPlanHref: string;
}

const FIELD_CLASS =
  'min-h-12 rounded-card border bg-surface-raised px-3 text-base text-text border-border-strong';

/**
 * Section 16.1 (RN45 to RN47): the current plan of the client, the plan change ("trocar plano"), the end
 * of the plan ("encerrar plano"), and the history. The client page does not show the plan.
 */
export function ServicePlanTab({ container, client, newPlanHref }: ServicePlanTabProps) {
  const plan = useClientServicePlan(container, client.id);
  const canWrite = container.authStore.getState().can('service-plan:write');

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-text">{t('servicePlans.client.title')}</h2>
        <p className="text-sm text-text-muted">{t('servicePlans.client.privacyNote')}</p>
      </div>
      {plan.isPending && <Skeleton lines={4} />}
      {plan.isError && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-card bg-danger-soft p-4 text-danger-soft-fg"
        >
          <p>
            {t('servicePlans.client.loadError')}{' '}
            {isHttpError(plan.error) ? tError(plan.error.code) : t('common.networkError')}
          </p>
          <div>
            <Button variant="secondary" onClick={() => void plan.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        </div>
      )}
      {plan.isSuccess && (
        <>
          <CurrentPlan
            container={container}
            clientId={client.id}
            current={plan.data.current}
            canWrite={canWrite}
          />
          {canWrite && (
            <AssignForm
              container={container}
              clientId={client.id}
              current={plan.data.current}
              newPlanHref={newPlanHref}
            />
          )}
          <History periods={plan.data.history} />
        </>
      )}
    </div>
  );
}

/** The end of the current plan ("encerrar plano"): the mutation, the dialog state, and the toasts. */
function useEndPlan(container: Container, clientId: string) {
  const end = useEndClientServicePlan(container, clientId);
  const [open, setOpen] = useState(false);
  /** True after a successful end, until the focus moves to the "Plano atual" heading (P2-W8). */
  const [ended, setEnded] = useState(false);
  const toast = container.uiStore.getState().pushToast;

  async function handleEnd() {
    try {
      await end.mutateAsync();
      setOpen(false);
      setEnded(true);
      toast(t('servicePlans.client.ended'), 'success');
    } catch (error) {
      setOpen(false);
      toast(isHttpError(error) ? tError(error.code) : t('common.unknownError'), 'error');
      if (!isHttpError(error) || error.status >= 500)
        container.telemetry.trackError(error, { component: 'ServicePlanTab.end' });
    }
  }
  return { open, setOpen, ended, setEnded, pending: end.isPending, handleEnd };
}

/** The confirmation of the end of the plan. */
function EndPlanDialog({ planName, endPlan }: { planName: string; endPlan: EndPlan }) {
  const { open, setOpen, pending, handleEnd } = endPlan;
  return (
    <Modal
      open={open}
      title={t('servicePlans.client.endConfirmTitle', { name: planName })}
      onClose={() => setOpen(false)}
      footer={
        <>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            loading={pending}
            loadingLabel={t('servicePlans.client.ending')}
            onClick={() => void handleEnd()}
          >
            {t('servicePlans.client.endConfirmAction')}
          </Button>
        </>
      }
    >
      <p className="text-sm text-text">{t('servicePlans.client.endConfirmBody')}</p>
    </Modal>
  );
}

type EndPlan = ReturnType<typeof useEndPlan>;

function CurrentPlan({
  container,
  clientId,
  current,
  canWrite,
}: {
  container: Container;
  clientId: string;
  current: ClientServicePlan | null;
  canWrite: boolean;
}) {
  const endPlan = useEndPlan(container, clientId);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { ended, open, setEnded } = endPlan;

  // P2-W8: the end removes the dialog and the "Encerrar plano" button. Without a focus move, the focus
  // goes to BODY. The effect runs after the effect of the Modal closes the dialog, so the heading is not
  // inert. The heading stays mounted with and without a current plan.
  useEffect(() => {
    if (!ended || open) return;
    focusProgrammatically(headingRef.current);
    setEnded(false);
  }, [ended, open, setEnded]);

  return (
    <section
      aria-labelledby="client-plan-current-title"
      className="flex flex-col gap-2 rounded-card border border-border bg-surface-raised p-4"
    >
      <h3
        ref={headingRef}
        id="client-plan-current-title"
        tabIndex={-1}
        className="text-sm font-medium text-text-muted"
      >
        {t('servicePlans.client.current')}
      </h3>
      {current ? (
        <>
          <p className="text-lg font-semibold text-text">{current.planName}</p>
          <p className="text-base text-text">{priceLabel(current.priceCents, current.period)}</p>
          <p className="text-sm text-text-muted">
            {t('servicePlans.client.since', { date: formatPlanDate(current.startsOn) })}
          </p>
          {canWrite && (
            <div>
              <Button variant="secondary" onClick={() => endPlan.setOpen(true)}>
                {t('servicePlans.client.endAction')}
              </Button>
            </div>
          )}
          <EndPlanDialog planName={current.planName} endPlan={endPlan} />
        </>
      ) : (
        <p className="text-base text-text">{t('servicePlans.client.none')}</p>
      )}
    </section>
  );
}

/** The state and the submit of the plan change: the local checks first, then the API (RN45, RN46). */
function useAssignPlan(
  container: Container,
  clientId: string,
  current: ClientServicePlan | null,
  options: readonly ServicePlan[],
) {
  const assign = useAssignClientServicePlan(container, clientId);
  const submit = useFormSubmit(container.telemetry, 'ServicePlanTab.assign');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);
  const [planId, setPlanId] = useState('');
  const [startsOn, setStartsOn] = useState(() => todayInPlanZone());

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const local = validateAssignment({ planId, startsOn }, current, options, todayInPlanZone());
    const ok = await submit.run(
      () => assign.mutateAsync({ planId, startsOn }).then(() => undefined),
      local,
    );
    if (ok) {
      setPlanId('');
      container.uiStore.getState().pushToast(t('servicePlans.client.assigned'), 'success');
    }
  }
  return { submit, formRef, planId, setPlanId, startsOn, setStartsOn, handleSubmit };
}

type AssignPlan = ReturnType<typeof useAssignPlan>;

/** The select of the active plans, with the price of each plan. */
function PlanSelect({ assign, options }: { assign: AssignPlan; options: ServicePlan[] }) {
  const { planId, setPlanId, submit } = assign;
  const error = submit.fieldErrors.planId;
  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor="client-plan-select"
        className={`text-sm font-medium text-text ${REQUIRED_LABEL}`}
      >
        {t('servicePlans.client.planLabel')}
      </label>
      <select
        id="client-plan-select"
        required
        value={planId}
        onChange={(e) => setPlanId(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'client-plan-select-error' : undefined}
        className={FIELD_CLASS}
      >
        <option value="">{t('servicePlans.client.planPlaceholder')}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {`${option.name} (${priceLabel(option.priceCents, option.period)})`}
          </option>
        ))}
      </select>
      {error && (
        <p id="client-plan-select-error" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** The start date. A plan change shows a hint about the end of the current plan. */
function StartField({ assign, hasCurrent }: { assign: AssignPlan; hasCurrent: boolean }) {
  const { startsOn, setStartsOn, submit } = assign;
  const error = submit.fieldErrors.startsOn;
  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor="client-plan-start"
        className={`text-sm font-medium text-text ${REQUIRED_LABEL}`}
      >
        {t('servicePlans.client.startLabel')}
      </label>
      <input
        id="client-plan-start"
        type="date"
        required
        max={todayInPlanZone()}
        value={startsOn}
        onChange={(e) => setStartsOn(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={
          error ? 'client-plan-start-error' : hasCurrent ? 'client-plan-start-hint' : undefined
        }
        className={FIELD_CLASS}
      />
      {error ? (
        <p id="client-plan-start-error" className="text-sm text-danger">
          {error}
        </p>
      ) : (
        hasCurrent && (
          <p id="client-plan-start-hint" className="text-sm text-text-muted">
            {t('servicePlans.client.startHint')}
          </p>
        )
      )}
    </div>
  );
}

interface AssignPlanFormProps {
  assign: AssignPlan;
  options: ServicePlan[];
  hasCurrent: boolean;
  hydrated: boolean;
}

/** The form of the plan change: the plan, the start date, the form error, and the submit. */
function AssignPlanForm({ assign, options, hasCurrent, hydrated }: AssignPlanFormProps) {
  const { submit, formRef, handleSubmit } = assign;
  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex max-w-md flex-col gap-3">
      <PlanSelect assign={assign} options={options} />
      <StartField assign={assign} hasCurrent={hasCurrent} />
      {submit.formError && (
        <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
          {submit.formError}
        </p>
      )}
      <div>
        <Button
          type="submit"
          disabled={!hydrated}
          loading={submit.busy}
          loadingLabel={t('servicePlans.client.assigning')}
        >
          {t('servicePlans.client.assignAction')}
        </Button>
      </div>
    </form>
  );
}

function AssignForm({
  container,
  clientId,
  current,
  newPlanHref,
}: {
  container: Container;
  clientId: string;
  current: ClientServicePlan | null;
  newPlanHref: string;
}) {
  const hydrated = useHydrated();
  const plans = useActiveServicePlans(container);
  const options: ServicePlan[] = plans.data ?? [];
  const assign = useAssignPlan(container, clientId, current, options);
  const titleKey = current ? 'servicePlans.client.changeTitle' : 'servicePlans.client.assignTitle';

  if (plans.isPending) return <Skeleton lines={2} />;
  return (
    <section aria-labelledby="client-plan-assign-title" className="flex flex-col gap-3">
      <h3 id="client-plan-assign-title" className="text-base font-semibold text-text">
        {t(titleKey)}
      </h3>
      {plans.isError && (
        <p role="alert" className="text-sm text-danger">
          {isHttpError(plans.error) ? tError(plans.error.code) : t('common.networkError')}
        </p>
      )}
      {plans.isSuccess && options.length === 0 ? (
        <p className="text-sm text-text">
          {t('servicePlans.client.noActivePlans')}{' '}
          <a href={newPlanHref} className="font-medium text-primary underline">
            {t('servicePlans.client.createPlanLink')}
          </a>
        </p>
      ) : (
        <AssignPlanForm
          assign={assign}
          options={options}
          hasCurrent={current !== null}
          hydrated={hydrated}
        />
      )}
    </section>
  );
}

function History({ periods }: { periods: ClientServicePlan[] }) {
  return (
    <section aria-labelledby="client-plan-history-title" className="flex flex-col gap-2">
      <h3 id="client-plan-history-title" className="text-base font-semibold text-text">
        {t('servicePlans.client.historyTitle')}
      </h3>
      {periods.length === 0 ? (
        <p className="text-sm text-text-muted">{t('servicePlans.client.historyEmpty')}</p>
      ) : (
        <ol className="flex flex-col divide-y divide-border">
          {periods.map((period) => (
            <li key={period.id} className="flex flex-col gap-0.5 py-2">
              <span className="text-base text-text">{period.planName}</span>
              <span className="text-sm text-text">
                {priceLabel(period.priceCents, period.period)}
              </span>
              <span className="text-xs text-text-muted">
                {period.endsOn
                  ? t('servicePlans.client.historyPeriod', {
                      start: formatPlanDate(period.startsOn),
                      end: formatPlanDate(period.endsOn),
                    })
                  : t('servicePlans.client.historyPeriodOpen', {
                      start: formatPlanDate(period.startsOn),
                    })}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
