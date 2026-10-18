import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { TokenResponse } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError, isNetworkError } from '../../services/http.ts';
import { AuthCard } from './AuthCard.tsx';

export interface ConfirmRegistrationProps {
  container: Container;
  /** The token of the e-mail link (`?token=`). */
  token: string | null;
  /** Called when the session is open. The island opens the trainer area. */
  onSuccess: () => void;
}

type Step = { kind: 'working' } | { kind: 'invalid' } | { kind: 'failed'; message: string };

/**
 * Sends the token one time and returns the step of the page. The token works only one time: the
 * StrictMode double effect must not send it two times.
 */
function useConfirmRegistration(container: Container, token: string | null, onSuccess: () => void) {
  const [step, setStep] = useState<Step>(token ? { kind: 'working' } : { kind: 'invalid' });
  const sent = useRef(false);

  const confirm = useCallback(async () => {
    if (!token) return;
    setStep({ kind: 'working' });
    try {
      const session = await container.http.post(
        '/v1/auth/register/confirm',
        { token },
        { anonymous: true, schema: TokenResponse },
      );
      container.authStore
        .getState()
        .setSession(session.accessToken, session.expiresIn, session.user);
      container.telemetry.trackEvent('auth.register.confirm');
      onSuccess();
    } catch (error) {
      if (isHttpError(error) && (error.status === 404 || error.status === 400)) {
        setStep({ kind: 'invalid' });
        return;
      }
      if (isNetworkError(error)) {
        setStep({ kind: 'failed', message: t('common.networkError') });
        return;
      }
      container.telemetry.trackError(error, { component: 'confirm-registration' });
      setStep({
        kind: 'failed',
        message: isHttpError(error) ? tError(error.code) : t('common.unknownError'),
      });
    }
  }, [container, token, onSuccess]);

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void confirm();
  }, [confirm]);

  return { step, confirm };
}

/** A used, expired, or unknown token: the error and a link to register again. */
function InvalidLink({ loginLink }: { loginLink: ReactNode }) {
  return (
    <AuthCard title={t('auth.confirmInvalidTitle')} footer={loginLink}>
      <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
        {t('auth.confirmInvalid')}
      </p>
      <a
        href="/register"
        className="inline-flex min-h-12 items-center justify-center rounded-card bg-primary px-4 font-semibold text-primary-fg"
      >
        {t('auth.confirmRegisterAgain')}
      </a>
    </AuthCard>
  );
}

/**
 * Patch 2 (S8, section 16.4): the page of the confirmation link. It sends the token once, stores the
 * session as the login does, and opens the trainer area. A used, expired, or unknown token shows a pt-BR
 * error with a link to register again. A network or server error shows a retry button.
 */
export function ConfirmRegistration({ container, token, onSuccess }: ConfirmRegistrationProps) {
  const { step, confirm } = useConfirmRegistration(container, token, onSuccess);

  const loginLink = (
    <a href="/login" className="font-semibold text-primary underline">
      {t('auth.goToLogin')}
    </a>
  );

  if (step.kind === 'invalid') return <InvalidLink loginLink={loginLink} />;

  if (step.kind === 'failed') {
    return (
      <AuthCard title={t('auth.confirmTitle')} footer={loginLink}>
        <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
          {step.message}
        </p>
        <Button type="button" block size="lg" onClick={() => void confirm()}>
          {t('common.retry')}
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t('auth.confirmTitle')}>
      <p role="status" className="rounded-card bg-primary-soft p-3 text-sm text-primary-soft-fg">
        {t('auth.confirmWorking')}
      </p>
    </AuthCard>
  );
}
