import { useState, type FormEvent } from 'react';
import { RegisterAccepted } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { AuthCard } from './AuthCard.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';
import { useSubmit } from './useSubmit.ts';
import {
  formValues,
  RegisterForm as RegisterSchema,
  TERMS_VERSION,
  validate,
} from './validation.ts';

export interface RegisterFormProps {
  container: Container;
}

/**
 * Trainer self sign-up (RN04). The password rules come from the contracts schema.
 * Patch 2 (S8): the API answers 202 for every e-mail, so the form shows the same "check your e-mail" text
 * for a new and for a known e-mail. The account exists after the link of the e-mail (`/confirm-registration`).
 */
export function RegisterForm({ container }: RegisterFormProps) {
  const [done, setDone] = useState(false);
  const submit = useSubmit(container.telemetry, 'register');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    const parsed = validate(RegisterSchema, {
      name: values.name,
      email: values.email,
      password: values.password,
      tenantName: values.tenantName ? values.tenantName : undefined,
      acceptedTermsVersion: values.acceptTerms === true ? TERMS_VERSION : '',
    });
    const errors = parsed.ok ? {} : { ...parsed.errors };
    if (values.password !== values.passwordConfirm)
      errors.passwordConfirm = t('form.passwordMismatch');
    if (!parsed.ok || Object.keys(errors).length > 0) {
      await submit.run(async () => undefined, errors);
      return;
    }
    const ok = await submit.run(async () => {
      await container.http.post('/v1/auth/register', parsed.data, {
        anonymous: true,
        schema: RegisterAccepted,
      });
      container.telemetry.trackEvent('auth.register');
    });
    if (ok) setDone(true);
  }

  if (done) {
    return (
      <AuthCard title={t('auth.registerDoneTitle')}>
        <p role="status" className="rounded-card bg-success-soft p-3 text-sm text-success-soft-fg">
          {t('auth.registerDone')}
        </p>
        <p className="text-sm text-text-muted">{t('auth.registerDoneHint')}</p>
        <a
          href="/login"
          className="inline-flex min-h-12 items-center justify-center rounded-card bg-primary px-4 font-semibold text-primary-fg"
        >
          {t('auth.goToLogin')}
        </a>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title={t('auth.registerTitle')}
      subtitle={t('auth.registerSubtitle')}
      footer={
        <>
          {t('auth.hasAccount')}{' '}
          <a href="/login" className="font-semibold text-primary underline">
            {t('auth.goToLogin')}
          </a>
        </>
      }
    >
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <Input
          name="name"
          label={t('form.name')}
          autoComplete="name"
          required
          error={submit.fieldErrors.name}
        />
        <Input
          name="email"
          label={t('form.email')}
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          error={submit.fieldErrors.email}
        />
        <Input
          name="tenantName"
          label={`${t('form.tenantName')} (${t('common.optional')})`}
          autoComplete="organization"
          error={submit.fieldErrors.tenantName}
        />
        <Input
          name="password"
          label={t('form.password')}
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
        <div className="flex flex-col gap-1">
          <label className="flex items-start gap-3 text-sm text-text">
            <input
              type="checkbox"
              name="acceptTerms"
              className="mt-1 size-5 accent-primary"
              aria-invalid={submit.fieldErrors.acceptedTermsVersion ? true : undefined}
              aria-describedby={
                submit.fieldErrors.acceptedTermsVersion ? 'register-terms-error' : undefined
              }
            />
            <span>{t('form.acceptTerms')}</span>
          </label>
          {submit.fieldErrors.acceptedTermsVersion && (
            <p id="register-terms-error" className="text-sm text-danger">
              {submit.fieldErrors.acceptedTermsVersion}
            </p>
          )}
        </div>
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
          loadingLabel={t('auth.registerLoading')}
        >
          {t('auth.registerAction')}
        </Button>
      </form>
    </AuthCard>
  );
}
