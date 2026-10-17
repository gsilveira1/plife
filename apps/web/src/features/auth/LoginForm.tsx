import { useEffect, useRef, useState, type FormEvent } from 'react';
import { TotpCode } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';
import { Input } from '../../components/Input.tsx';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { AuthCard } from './AuthCard.tsx';
import { useSubmit } from './useSubmit.ts';
import { formValues, LoginForm as LoginSchema, validate } from './validation.ts';

export interface LoginFormProps {
  container: Container;
  /** Called when the session is open. The island decides where to go. */
  onSuccess: () => void;
  notice?: string | undefined;
}

/** E-mail + password, then the MFA code step when the API answers `mfaRequired` (section 7.5). */
export function LoginForm({ container, onSuccess, notice }: LoginFormProps) {
  const [step, setStep] = useState<'credentials' | 'mfa'>('credentials');
  const submit = useSubmit(container.telemetry, 'login');
  const auth = container.authStore;
  const formRef = useFocusFirstInvalid(submit.fieldErrors);
  const codeRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const stepChanged = useRef(false);

  // The step swap removes the focused button. Move the focus to the first field of the new step.
  useEffect(() => {
    if (!stepChanged.current) return;
    (step === 'mfa' ? codeRef : emailRef).current?.focus();
  }, [step]);

  function changeStep(next: 'credentials' | 'mfa') {
    stepChanged.current = true;
    setStep(next);
  }

  async function handleCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = validate(LoginSchema, formValues(event.currentTarget));
    if (!parsed.ok) {
      await submit.run(async () => undefined, parsed.errors);
      return;
    }
    const data = parsed.data;
    const outcome = { value: 'ok' as 'ok' | 'mfa' };
    const ok = await submit.run(async () => {
      outcome.value = await auth.getState().login(data.email, data.password);
    });
    if (!ok) return;
    if (outcome.value === 'mfa') changeStep('mfa');
    else onSuccess();
  }

  async function handleMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(formValues(event.currentTarget).code ?? '');
    if (!TotpCode.safeParse(code).success) {
      await submit.run(async () => undefined, { code: t('errors.MFA_INVALID') });
      return;
    }
    const ok = await submit.run(() => auth.getState().verifyMfa(code));
    if (ok) onSuccess();
  }

  if (step === 'mfa') {
    return (
      <AuthCard title={t('auth.mfaTitle')} subtitle={t('auth.mfaSubtitle')}>
        <form ref={formRef} onSubmit={handleMfa} noValidate className="flex flex-col gap-4">
          <Input
            ref={codeRef}
            name="code"
            label={t('auth.mfaCode')}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            error={submit.fieldErrors.code}
          />
          {submit.formError && (
            <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
              {submit.formError}
            </p>
          )}
          <Button type="submit" block size="lg" loading={submit.busy}>
            {t('auth.mfaAction')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            block
            onClick={() => {
              auth.getState().setMfaToken(null);
              changeStep('credentials');
            }}
          >
            {t('auth.mfaBack')}
          </Button>
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title={t('auth.loginTitle')}
      subtitle={t('auth.loginSubtitle')}
      footer={
        <>
          {t('auth.noAccount')}{' '}
          <a href="/register" className="font-semibold text-primary underline">
            {t('auth.createAccount')}
          </a>
        </>
      }
    >
      {notice && (
        <p role="status" className="rounded-card bg-primary-soft p-3 text-sm text-primary-soft-fg">
          {notice}
        </p>
      )}
      <form ref={formRef} onSubmit={handleCredentials} noValidate className="flex flex-col gap-4">
        <Input
          ref={emailRef}
          name="email"
          label={t('form.email')}
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          error={submit.fieldErrors.email}
        />
        <Input
          name="password"
          label={t('form.password')}
          type="password"
          autoComplete="current-password"
          revealable
          required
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
          loadingLabel={t('auth.loginLoading')}
        >
          {t('auth.loginAction')}
        </Button>
        <a
          href="/reset-password"
          className="text-center text-sm font-medium text-primary underline"
        >
          {t('auth.forgotPassword')}
        </a>
      </form>
    </AuthCard>
  );
}
