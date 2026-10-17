import { useCallback, useState } from 'react';
import { t, tError } from '../../i18n/index.ts';
import { isHttpError, isNetworkError, type HttpError } from '../../services/http.ts';
import type { Telemetry } from '../../services/telemetry.ts';
import type { FieldErrors } from './validation.ts';

export interface FormSubmitState {
  busy: boolean;
  formError: string | null;
  fieldErrors: FieldErrors;
  /** The API problem of the last failure, so a page can show a specific message (for example the plan limit). */
  problem: HttpError | null;
}

/**
 * Submit handler of the client forms. Every failure becomes a visible message: field errors from the local
 * validation or from the API (`errors`), a form error for the other codes, and a telemetry record for
 * unexpected errors. Nothing is swallowed.
 */
export function useFormSubmit(telemetry: Telemetry, component: string) {
  const [state, setState] = useState<FormSubmitState>({
    busy: false,
    formError: null,
    fieldErrors: {},
    problem: null,
  });

  const run = useCallback(
    async (task: () => Promise<void>, localErrors?: FieldErrors): Promise<boolean> => {
      if (localErrors && Object.keys(localErrors).length > 0) {
        setState({ busy: false, formError: null, fieldErrors: localErrors, problem: null });
        return false;
      }
      setState({ busy: true, formError: null, fieldErrors: {}, problem: null });
      try {
        await task();
        setState({ busy: false, formError: null, fieldErrors: {}, problem: null });
        return true;
      } catch (error) {
        if (isHttpError(error)) {
          const fieldErrors: FieldErrors = {};
          for (const e of error.problem.errors ?? [])
            fieldErrors[e.path.split('.')[0] ?? e.path] = e.message;
          setState({
            busy: false,
            formError: Object.keys(fieldErrors).length ? null : tError(error.code),
            fieldErrors,
            problem: error,
          });
          if (error.status >= 500) telemetry.trackError(error, { component });
        } else if (isNetworkError(error)) {
          setState({
            busy: false,
            formError: t('common.networkError'),
            fieldErrors: {},
            problem: null,
          });
        } else {
          telemetry.trackError(error, { component });
          setState({
            busy: false,
            formError: t('common.unknownError'),
            fieldErrors: {},
            problem: null,
          });
        }
        return false;
      }
    },
    [telemetry, component],
  );

  return { ...state, run };
}
