import { useCallback, useState } from 'react';
import { t, tError } from '../../i18n/index.ts';
import { isHttpError, isNetworkError } from '../../services/http.ts';
import type { Telemetry } from '../../services/telemetry.ts';
import type { FieldErrors } from './validation.ts';

export interface SubmitState {
  busy: boolean;
  formError: string | null;
  fieldErrors: FieldErrors;
}

/**
 * Shared submit handler of the auth forms. Every failure becomes a visible message: field errors from
 * validation (local or 422 from the API), a form error for other API codes, and a telemetry record
 * for unexpected errors.
 */
export function useSubmit(telemetry: Telemetry, component: string) {
  const [state, setState] = useState<SubmitState>({
    busy: false,
    formError: null,
    fieldErrors: {},
  });

  const run = useCallback(
    async (task: () => Promise<void>, localErrors?: FieldErrors): Promise<boolean> => {
      if (localErrors && Object.keys(localErrors).length > 0) {
        setState({ busy: false, formError: null, fieldErrors: localErrors });
        return false;
      }
      setState({ busy: true, formError: null, fieldErrors: {} });
      try {
        await task();
        setState({ busy: false, formError: null, fieldErrors: {} });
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
          });
          if (error.status >= 500) telemetry.trackError(error, { component });
        } else if (isNetworkError(error)) {
          setState({ busy: false, formError: t('common.networkError'), fieldErrors: {} });
        } else {
          telemetry.trackError(error, { component });
          setState({ busy: false, formError: t('common.unknownError'), fieldErrors: {} });
        }
        return false;
      }
    },
    [telemetry, component],
  );

  return { ...state, run };
}
