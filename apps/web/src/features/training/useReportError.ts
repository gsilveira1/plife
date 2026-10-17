import { useEffect } from 'react';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';

/**
 * Sends a query error to the telemetry one time for each new error. A 4xx answer is an expected
 * business result and the page shows it; a network error or a 5xx answer is a fault.
 */
export function useReportError(container: Container, error: unknown, component: string): void {
  useEffect(() => {
    if (!error) return;
    if (isHttpError(error) && error.status < 500) return;
    container.telemetry.trackError(error, { component });
  }, [container, error, component]);
}
