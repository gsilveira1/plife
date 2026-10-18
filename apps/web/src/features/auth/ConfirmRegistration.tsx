import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { RegistrationPreview, TokenResponse } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';
import { Input } from '../../components/Input.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError, isNetworkError } from '../../services/http.ts';
import { AuthCard } from './AuthCard.tsx';
import { useSubmit } from './useSubmit.ts';
import { ConfirmPasswordForm, formValues, validate } from './validation.ts';

export interface ConfirmRegistrationProps {
  container: Container;
  /** The token of the e-mail link (`takeLinkToken`: the fragment, an old query, or the tab). */
  token: string | null;
  /** Called when the session is open. The island opens the trainer area. */
  onSuccess: () => void;
  /** Called after a success or a bad token: the island removes the token from the tab. */
  onTokenSpent?: () => void;
}

/** The state of the preview: the e-mail of the token, before the person chooses the password. */
type Preview =
  | { kind: 'loading' }
  | { kind: 'ready'; email: string; afterRetry: boolean }
  | { kind: 'invalid' }
  | { kind: 'failed'; message: string; busy: boolean };

/** A used, expired, or unknown token (404), or a malformed one (400). */
function isBadToken(error: unknown): boolean {
  return isHttpError(error) && (error.status === 404 || error.status === 400);
}

/**
 * P2-S4: when the page opens it sends only the preview (`POST /v1/auth/register/preview`). The preview
 * neither uses the token nor opens a session, so a link scanner that opens the page creates no account.
 * The StrictMode double effect sends it one time.
 */
function usePreview(container: Container, token: string | null, onTokenSpent?: () => void) {
  const [preview, setPreview] = useState<Preview>(
    token ? { kind: 'loading' } : { kind: 'invalid' },
  );
  const sent = useRef(false);

  const load = useCallback(
    async (afterRetry: boolean) => {
      if (!token) return;
      try {
        const answer = await container.http.post(
          '/v1/auth/register/preview',
          { token },
          { anonymous: true, schema: RegistrationPreview },
        );
        setPreview({ kind: 'ready', email: answer.email, afterRetry });
      } catch (error) {
        if (isBadToken(error)) {
          onTokenSpent?.();
          setPreview({ kind: 'invalid' });
          return;
        }
        if (!isNetworkError(error))
          container.telemetry.trackError(error, { component: 'confirm-registration' });
        setPreview({
          kind: 'failed',
          busy: false,
          message: isNetworkError(error)
            ? t('common.networkError')
            : isHttpError(error)
              ? tError(error.code)
              : t('common.unknownError'),
        });
      }
    },
    [container, token, onTokenSpent],
  );

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void load(false);
  }, [load]);

  /** P2-W9: the retry button stays in the page (busy) while the preview works. */
  const retry = useCallback(() => {
    setPreview((current) => (current.kind === 'failed' ? { ...current, busy: true } : current));
    void load(true);
  }, [load]);

  return { preview, setPreview, retry };
}

/** A used, expired, or unknown token: the error and a link to register again. The focus goes to the heading. */
function InvalidLink({ loginLink }: { loginLink: ReactNode }) {
  return (
    <AuthCard title={t('auth.confirmInvalidTitle')} footer={loginLink} focusTitle>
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

interface PasswordFormProps {
  container: Container;
  token: string;
  email: string;
  focusTitle: boolean;
  footer: ReactNode;
  onInvalid: () => void;
  onSuccess: () => void;
  onTokenSpent?: (() => void) | undefined;
}

/**
 * The password form. The confirmation sends the token and the password together. A network error keeps
 * the form (and the typed password) and puts the focus back on the button, which tries again.
 */
function PasswordForm({
  container,
  token,
  email,
  focusTitle,
  footer,
  onInvalid,
  onSuccess,
  onTokenSpent,
}: PasswordFormProps) {
  const submit = useSubmit(container.telemetry, 'confirm-registration');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    const parsed = validate(ConfirmPasswordForm, { token, password: values.password });
    if (!parsed.ok) {
      await submit.run(async () => undefined, parsed.errors);
      return;
    }
    let invalid = false;
    const ok = await submit.run(async () => {
      try {
        const session = await container.http.post('/v1/auth/register/confirm', parsed.data, {
          anonymous: true,
          schema: TokenResponse,
        });
        container.authStore
          .getState()
          .setSession(session.accessToken, session.expiresIn, session.user);
        container.telemetry.trackEvent('auth.register.confirm');
      } catch (error) {
        if (!isBadToken(error)) throw error;
        invalid = true;
      }
    });
    if (invalid) {
      onTokenSpent?.();
      onInvalid();
      return;
    }
    if (ok) {
      onTokenSpent?.();
      onSuccess();
      return;
    }
    // The disabled busy button can lose the focus: give it back, so that a second press tries again.
    if (document.activeElement === document.body || document.activeElement === null)
      formRef.current?.querySelector<HTMLButtonElement>('button[type="submit"]')?.focus();
  }

  return (
    <AuthCard
      title={t('auth.confirmTitle')}
      subtitle={t('auth.confirmSubtitle')}
      footer={footer}
      focusTitle={focusTitle}
    >
      <p className="text-sm text-text">
        {t('auth.confirmFor')} <strong className="break-all">{email}</strong>
      </p>
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {/* The password manager saves the new password for this e-mail (no visible field). */}
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        <Input
          name="password"
          label={t('form.password')}
          type="password"
          autoComplete="new-password"
          revealable
          required
          hint={t('auth.confirmPasswordRules')}
          persistentHint
          error={submit.fieldErrors.password}
        />
        {submit.formError && (
          <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
            {submit.formError}
          </p>
        )}
        <Button
          type="submit"
          block
          size="lg"
          loading={submit.busy}
          loadingLabel={t('auth.confirmLoading')}
        >
          {t('auth.confirmAction')}
        </Button>
      </form>
    </AuthCard>
  );
}

/**
 * Patch 2 (S8, section 16.4) and wave C (HITL decision): the page of the confirmation link. It shows the
 * e-mail of the token and asks for the password. The confirmation creates the account, stores the session
 * as the login does, and opens the trainer area. A used, expired, or unknown token shows a pt-BR error
 * with a link to register again, and the focus goes to its heading.
 */
export function ConfirmRegistration({
  container,
  token,
  onSuccess,
  onTokenSpent,
}: ConfirmRegistrationProps) {
  const { preview, setPreview, retry } = usePreview(container, token, onTokenSpent);

  const loginLink = (
    <a href="/login" className="font-semibold text-primary underline">
      {t('auth.goToLogin')}
    </a>
  );

  if (preview.kind === 'invalid' || !token) return <InvalidLink loginLink={loginLink} />;

  if (preview.kind === 'failed') {
    return (
      <AuthCard title={t('auth.confirmTitle')} footer={loginLink}>
        <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
          {preview.message}
        </p>
        <Button type="button" block size="lg" loading={preview.busy} onClick={retry}>
          {t('common.retry')}
        </Button>
      </AuthCard>
    );
  }

  if (preview.kind === 'ready') {
    return (
      <PasswordForm
        container={container}
        token={token}
        email={preview.email}
        focusTitle={preview.afterRetry}
        footer={loginLink}
        onInvalid={() => setPreview({ kind: 'invalid' })}
        onSuccess={onSuccess}
        onTokenSpent={onTokenSpent}
      />
    );
  }

  return (
    <AuthCard title={t('auth.confirmTitle')}>
      <p role="status" className="rounded-card bg-primary-soft p-3 text-sm text-primary-soft-fg">
        {t('auth.confirmChecking')}
      </p>
    </AuthCard>
  );
}
