import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import {
  AdminJobActionRequest,
  AdminJobWindow,
  RunPrimaryJobRequest,
} from '@personallife/contracts';
import { Button } from '../../../components/Button.tsx';
import { Input } from '../../../components/Input.tsx';
import { Modal } from '../../../components/Modal.tsx';
import { focusProgrammatically, useFocusFirstInvalid } from '../../../components/focus.ts';
import { t, tError } from '../../../i18n/index.ts';
import { isHttpError, isNetworkError } from '../../../services/http.ts';
import type { Telemetry } from '../../../services/telemetry.ts';
import type { FieldErrors } from '../../auth/validation.ts';
import { FormError, TextArea } from '../fields.tsx';
import type { JobsApi } from './api.ts';

/** The minimum length of the reason (`AdminJobActionRequest`, `RunPrimaryJobRequest`). */
export const REASON_MIN = 10;

export type ActionRequest =
  { kind: 'retry' | 'cancel'; queue: string; id: string } | { kind: 'run'; jobType: string };

/** Validates the reason (and the window of a run); returns pt-BR field errors. */
export function actionErrors(
  request: ActionRequest,
  reason: string,
  jobWindow: string,
): FieldErrors {
  const errors: FieldErrors = {};
  if (!AdminJobActionRequest.safeParse({ reason }).success) {
    errors['reason'] = t('adminConsole.reasonTooShort', { min: REASON_MIN });
  }
  const trimmed = jobWindow.trim();
  if (request.kind === 'run' && trimmed && !AdminJobWindow.safeParse(trimmed).success) {
    errors['window'] = t('adminConsole.jobsWindowInvalid');
  }
  return errors;
}

/** The pt-BR message of a failed action. The codes of the panel have their own texts. */
export function actionErrorMessage(error: unknown): string {
  if (isHttpError(error, 'JOB_STATE_CONFLICT')) return t('adminConsole.jobsStateConflict');
  if (isHttpError(error, 'JOBS_DISABLED')) return t('adminConsole.jobsDisabled');
  if (isHttpError(error, 'NOT_FOUND')) return t('adminConsole.jobsNotFound');
  if (isHttpError(error)) return tError(error.code);
  if (isNetworkError(error)) return t('common.networkError');
  return t('common.unknownError');
}

/**
 * The result of an action (P2-W14). The live region announces `message`, a short text without ids. The
 * page shows `ids` (the task id and the audit id) as text, outside the live region.
 */
export interface ActionResult {
  message: string;
  ids: string;
}

export interface JobActionDialogProps {
  api: JobsApi;
  telemetry: Telemetry;
  request: ActionRequest;
  onClose: () => void;
  /** The confirmation starts: the page clears its live region, so the next result is a new text. */
  onStart: () => void;
  /** Receives the result for the live region of the page. */
  onDone: (result: ActionResult) => void;
}

function titleOf(request: ActionRequest): string {
  if (request.kind === 'run') return t('adminConsole.jobsRunTitle', { jobType: request.jobType });
  return request.kind === 'retry'
    ? t('adminConsole.jobsRetryTitle')
    : t('adminConsole.jobsCancelTitle');
}

function summaryOf(request: ActionRequest, jobWindow: string): string {
  if (request.kind === 'run') {
    return t('adminConsole.jobsConfirmRun', {
      jobType: request.jobType,
      window: jobWindow || t('adminConsole.jobsConfirmCurrentWindow'),
    });
  }
  const values = { id: request.id, queue: request.queue };
  return request.kind === 'retry'
    ? t('adminConsole.jobsConfirmRetry', values)
    : t('adminConsole.jobsConfirmCancel', values);
}

/** The visible ids of a result: the task id (when pg-boss created or changed one) and the audit id. */
function idsOf(jobId: string | null, auditId: string): string {
  return jobId
    ? t('adminConsole.jobsResultIds', { jobId, auditId })
    : t('adminConsole.jobsResultAudit', { auditId });
}

/** Sends the action to the API and returns the pt-BR result (P2-W14: a short announcement and the ids). */
async function sendAction(
  api: JobsApi,
  request: ActionRequest,
  reason: string,
  jobWindow: string,
): Promise<ActionResult> {
  if (request.kind === 'run') {
    const body = RunPrimaryJobRequest.parse({
      jobType: request.jobType,
      reason,
      ...(jobWindow.trim() ? { window: jobWindow.trim() } : {}),
    });
    const result = await api.run(body);
    return {
      message: result.jobId
        ? t('adminConsole.jobsDoneRun', { queue: result.queue })
        : t('adminConsole.jobsDoneRunSkipped', { queue: result.queue }),
      ids: idsOf(result.jobId, result.auditId),
    };
  }
  const body = AdminJobActionRequest.parse({ reason });
  const call = request.kind === 'retry' ? api.retry : api.cancel;
  const result = await call(request.queue, request.id, body);
  return {
    message: t(
      request.kind === 'retry' ? 'adminConsole.jobsDoneRetry' : 'adminConsole.jobsDoneCancel',
    ),
    ids: idsOf(result.job.id, result.auditId),
  };
}

/**
 * The focus of the two steps. The parent effect runs after the effect of `Modal` (`showModal` moves the
 * focus to the dialog), so the first field keeps the focus: at the start, and when step 2 goes back to
 * step 1. Returns the ref of the summary of step 2.
 */
function useStepFocus(step: 'form' | 'confirm', formRef: RefObject<HTMLFormElement | null>) {
  const summaryRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (step === 'confirm') focusProgrammatically(summaryRef.current);
    else formRef.current?.querySelector<HTMLElement>('input, textarea')?.focus();
  }, [step, formRef]);
  return summaryRef;
}

/** The state and the steps of `JobActionDialog`. */
function useJobAction({
  api,
  telemetry,
  request,
  onStart,
  onDone,
}: Omit<JobActionDialogProps, 'onClose'>) {
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [reason, setReason] = useState('');
  const [jobWindow, setJobWindow] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useFocusFirstInvalid(errors);
  const summaryRef = useStepFocus(step, formRef);

  function backToForm() {
    setStep('form');
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = actionErrors(request, reason, jobWindow);
    setErrors(found);
    if (Object.keys(found).length === 0) {
      setFormError(null);
      setStep('confirm');
    }
  }

  async function confirm() {
    setBusy(true);
    setFormError(null);
    onStart();
    try {
      onDone(await sendAction(api, request, reason, jobWindow));
    } catch (error) {
      if (!isHttpError(error) || error.status >= 500) {
        telemetry.trackError(error, { component: `admin.jobs.${request.kind}` });
      }
      setFormError(actionErrorMessage(error));
      setBusy(false);
      backToForm();
    }
  }

  const fields = { reason, setReason, jobWindow, setJobWindow, errors, formError };
  return { step, fields, busy, formRef, summaryRef, backToForm, review, confirm };
}

type JobAction = ReturnType<typeof useJobAction>;

/** Step 1: the optional window of a run and the reason. */
function ActionForm({
  action,
  request,
  onClose,
}: {
  action: JobAction;
  request: ActionRequest;
  onClose: () => void;
}) {
  const { formRef, review, fields } = action;
  const { reason, setReason, jobWindow, setJobWindow, errors, formError } = fields;
  return (
    <form ref={formRef} onSubmit={review} noValidate className="flex flex-col gap-4">
      {request.kind === 'run' && (
        <Input
          name="window"
          label={t('adminConsole.jobsWindow')}
          hint={t('adminConsole.jobsWindowHint')}
          value={jobWindow}
          onChange={(e) => setJobWindow(e.target.value)}
          error={errors['window']}
        />
      )}
      <TextArea
        name="reason"
        label={t('adminConsole.reason')}
        hint={t('adminConsole.reasonHint')}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        required
        minLength={REASON_MIN}
        error={errors['reason']}
      />
      <FormError message={formError} />
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={onClose}>
          {t('common.back')}
        </Button>
        <Button type="submit">{t('adminConsole.jobsReview')}</Button>
      </div>
    </form>
  );
}

/** Step 2: the summary, the reason, and the confirmation. */
function ActionConfirm({ action, request }: { action: JobAction; request: ActionRequest }) {
  const { busy, fields, summaryRef, backToForm, confirm } = action;
  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-base font-semibold">{t('adminConsole.jobsConfirmTitle')}</h3>
      <p ref={summaryRef} className="text-sm">
        {summaryOf(request, fields.jobWindow.trim())}
      </p>
      <p className="text-sm text-text-muted break-words">
        {t('adminConsole.jobsConfirmReason', { reason: fields.reason.trim() })}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={backToForm} disabled={busy}>
          {t('common.back')}
        </Button>
        <Button
          variant={request.kind === 'cancel' ? 'danger' : 'primary'}
          loading={busy}
          onClick={() => void confirm()}
        >
          {t('adminConsole.jobsConfirmAction')}
        </Button>
      </div>
    </div>
  );
}

/**
 * The dialog of an action of the panel, in two steps: (1) the reason (minimum 10 characters) and, for a
 * run, the optional window; (2) the confirmation with a summary. The focus moves to the first field, to
 * the summary of step 2, and back to the first invalid field.
 */
export function JobActionDialog({ onClose, ...props }: JobActionDialogProps) {
  const action = useJobAction(props);
  const { step } = action;
  return (
    <Modal open title={titleOf(props.request)} onClose={onClose}>
      {step === 'form' ? (
        <ActionForm action={action} request={props.request} onClose={onClose} />
      ) : (
        <ActionConfirm action={action} request={props.request} />
      )}
    </Modal>
  );
}
