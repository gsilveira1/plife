import { useEffect, useRef, useState, type FormEvent } from 'react';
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

export interface JobActionDialogProps {
  api: JobsApi;
  telemetry: Telemetry;
  request: ActionRequest;
  onClose: () => void;
  /** Receives the result text for the live region of the page. */
  onDone: (message: string) => void;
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

/**
 * The dialog of an action of the panel, in two steps: (1) the reason (minimum 10 characters) and, for a
 * run, the optional window; (2) the confirmation with a summary. The focus moves to the first field, to
 * the summary of step 2, and back to the first invalid field.
 */
export function JobActionDialog({
  api,
  telemetry,
  request,
  onClose,
  onDone,
}: JobActionDialogProps) {
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [reason, setReason] = useState('');
  const [jobWindow, setJobWindow] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useFocusFirstInvalid(errors);
  const summaryRef = useRef<HTMLParagraphElement>(null);

  // The parent effect runs after the effect of `Modal` (`showModal` moves the focus to the dialog), so the
  // first field keeps the focus: at the start, and when step 2 goes back to step 1.
  useEffect(() => {
    if (step === 'confirm') focusProgrammatically(summaryRef.current);
    else formRef.current?.querySelector<HTMLElement>('input, textarea')?.focus();
  }, [step, formRef]);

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
    try {
      if (request.kind === 'run') {
        const body = RunPrimaryJobRequest.parse({
          jobType: request.jobType,
          reason,
          ...(jobWindow.trim() ? { window: jobWindow.trim() } : {}),
        });
        const result = await api.run(body);
        onDone(
          result.jobId
            ? t('adminConsole.jobsDoneRun', {
                queue: result.queue,
                jobId: result.jobId,
                auditId: result.auditId,
              })
            : t('adminConsole.jobsDoneRunSkipped', {
                queue: result.queue,
                auditId: result.auditId,
              }),
        );
      } else {
        const body = AdminJobActionRequest.parse({ reason });
        const call = request.kind === 'retry' ? api.retry : api.cancel;
        const result = await call(request.queue, request.id, body);
        onDone(
          t(
            request.kind === 'retry' ? 'adminConsole.jobsDoneRetry' : 'adminConsole.jobsDoneCancel',
            {
              auditId: result.auditId,
            },
          ),
        );
      }
    } catch (error) {
      if (!isHttpError(error) || error.status >= 500) {
        telemetry.trackError(error, { component: `admin.jobs.${request.kind}` });
      }
      setFormError(actionErrorMessage(error));
      setBusy(false);
      backToForm();
    }
  }

  return (
    <Modal open title={titleOf(request)} onClose={onClose}>
      {step === 'form' ? (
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
      ) : (
        <div className="flex flex-col gap-4">
          <h3 className="text-base font-semibold">{t('adminConsole.jobsConfirmTitle')}</h3>
          <p ref={summaryRef} className="text-sm">
            {summaryOf(request, jobWindow.trim())}
          </p>
          <p className="text-sm text-text-muted break-words">
            {t('adminConsole.jobsConfirmReason', { reason: reason.trim() })}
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
      )}
    </Modal>
  );
}
