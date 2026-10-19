import { useState, type FormEvent } from 'react';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { AuthCard } from './AuthCard.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';
import { useSubmit } from './useSubmit.ts';
import { formValues, ResetConfirmForm, ResetRequestForm, validate } from './validation.ts';

export interface ResetPasswordFormProps {
  container: Container;
  /**
   * Token from the e-mail link (`takeLinkToken`: `#token=`, an old `?token=`, or the tab). Without it the
   * form asks for the e-mail.
   */
  token: string | null;
  /** Called after the new password is saved or after a used token: the island removes the token from the tab. */
  onTokenSpent?: () => void;
}

export function ResetPasswordForm({ container, token, onTokenSpent }: ResetPasswordFormProps) {
  const [done, setDone] = useState(false);
  const submit = useSubmit(container.telemetry, 'reset-password');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);

  async function handleRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = validate(ResetRequestForm, formValues(event.currentTarget));
    if (!parsed.ok) {
      await submit.run(async () => undefined, parsed.errors);
      return;
    }
    const data = parsed.data;
    const ok = await submit.run(() =>
      container.http.post('/v1/auth/password-reset', data, { anonymous: true }),
    );
    if (ok) setDone(true);
  }

  async function handleConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    const parsed = validate(ResetConfirmForm, { token, password: values.password });
    const errors = parsed.ok ? {} : { ...parsed.errors };
    if (values.password !== values.passwordConfirm)
      errors.passwordConfirm = t('form.passwordMismatch');
    if (errors.token) {
      errors.password = t('auth.resetTokenMissing');
      delete errors.token;
    }
    if (!parsed.ok || Object.keys(errors).length > 0) {
      await submit.run(async () => undefined, errors);
      return;
    }
    const ok = await submit.run(async () => {
      try {
        await container.http.post('/v1/auth/password-reset/confirm', parsed.data, {
          anonymous: true,
        });
      } catch (error) {
        // A used or expired token: forget it, so that the next visit asks for a new link.
        if (isHttpError(error) && error.status === 404) onTokenSpent?.();
        throw error;
      }
    });
    if (ok) {
      onTokenSpent?.();
      setDone(true);
    }
  }

  const footer = (
    <a href="/login" className="font-semibold text-primary underline">
      {t('auth.goToLogin')}
    </a>
  );

  if (done) {
    return (
      <AuthCard
        title={token ? t('auth.resetConfirmTitle') : t('auth.resetRequestTitle')}
        footer={footer}
      >
        <p role="status" className="rounded-card bg-success-soft p-3 text-sm text-success-soft-fg">
          {token ? t('auth.resetConfirmDone') : t('auth.resetRequestDone')}
        </p>
      </AuthCard>
    );
  }

  if (token) {
    return (
      <AuthCard
        title={t('auth.resetConfirmTitle')}
        subtitle={t('auth.resetConfirmSubtitle')}
        footer={footer}
      >
        <form ref={formRef} onSubmit={handleConfirm} noValidate className="flex flex-col gap-4">
          <Input
            name="password"
            label={t('auth.newPassword')}
            type="password"
            autoComplete="new-password"
            revealable
            required
            hint={t('form.passwordMin')}
            error={submit.fieldErrors.password}
          />
          <Input
            name="passwordConfirm"
            label={t('form.passwordConfirm')}
            type="password"
            autoComplete="new-password"
            required
            error={submit.fieldErrors.passwordConfirm}
          />
          {submit.formError && (
            <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
              {submit.formError}
            </p>
          )}
          <Button type="submit" block size="lg" loading={submit.busy}>
            {t('auth.resetConfirmAction')}
          </Button>
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title={t('auth.resetRequestTitle')}
      subtitle={t('auth.resetRequestSubtitle')}
      footer={footer}
    >
      <form ref={formRef} onSubmit={handleRequest} noValidate className="flex flex-col gap-4">
        <Input
          name="email"
          label={t('form.email')}
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          error={submit.fieldErrors.email}
        />
        {submit.formError && (
          <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
            {submit.formError}
          </p>
        )}
        <Button type="submit" block size="lg" loading={submit.busy}>
          {t('auth.resetRequestAction')}
        </Button>
      </form>
    </AuthCard>
  );
}
