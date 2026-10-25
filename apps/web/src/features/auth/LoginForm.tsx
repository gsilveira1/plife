import { useEffect, useRef, useState, type FormEvent } from 'react';
import { TotpCode } from '@personallife/contracts';
import { useStore } from 'zustand';
import { Button } from '../../components/Button.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';
import { Input } from '../../components/Input.tsx';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import type { LoginOutcome } from '../../stores/authStore.ts';
import { AuthCard } from './AuthCard.tsx';
import { QrCode } from './QrCode.tsx';
import { useSubmit } from './useSubmit.ts';
import { formValues, LoginForm as LoginSchema, validate } from './validation.ts';

export interface LoginFormProps {
  container: Container;
  /** Called when the session is open. The island decides where to go. */
  onSuccess: () => void;
  notice?: string | undefined;
}

type Step = 'credentials' | 'mfa' | 'mfa-setup';

/** The secret in groups of 4 characters, so that the user can type it in the authenticator app. */
function groupSecret(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(' ') ?? secret;
}

/**
 * E-mail + password, then the MFA code step when the API answers `mfaRequired` (section 7.5). A platform
 * user without MFA gets the setup step first: QR code, secret, and the first code (RN05).
 */
export function LoginForm({ container, onSuccess, notice }: LoginFormProps) {
  const [step, setStep] = useState<Step>('credentials');
  const submit = useSubmit(container.telemetry, 'login');
  const auth = container.authStore;
  const mfaSetup = useStore(auth, (s) => s.mfaSetup);
  const formRef = useFocusFirstInvalid(submit.fieldErrors);
  const codeRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const stepChanged = useRef(false);

  // The step swap removes the focused button. Move the focus to the first field of the new step.
  useEffect(() => {
    if (!stepChanged.current) return;
    (step === 'credentials' ? emailRef : codeRef).current?.focus();
  }, [step]);

  function changeStep(next: Step) {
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
    const outcome = { value: 'ok' as LoginOutcome };
    const ok = await submit.run(async () => {
      outcome.value = await auth.getState().login(data.email, data.password);
    });
    if (!ok) return;
    if (outcome.value === 'ok') onSuccess();
    else changeStep(outcome.value);
  }

  async function handleMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(formValues(event.currentTarget).code ?? '');
    if (!TotpCode.safeParse(code).success) {
      await submit.run(async () => undefined, { code: t('errors.MFA_INVALID') });
      return;
    }
    const state = auth.getState();
    const ok = await submit.run(() =>
      step === 'mfa-setup' ? state.enableMfa(code) : state.verifyMfa(code),
    );
    if (ok) onSuccess();
  }

  if (step !== 'credentials') {
    const setup = step === 'mfa-setup' ? mfaSetup : null;
    return (
      <AuthCard
        title={t(setup ? 'auth.mfaSetupTitle' : 'auth.mfaTitle')}
        subtitle={t(setup ? 'auth.mfaSetupSubtitle' : 'auth.mfaSubtitle')}
      >
        <form ref={formRef} onSubmit={handleMfa} noValidate className="flex flex-col gap-4">
          {setup && (
            <>
              <QrCode value={setup.otpauthUrl} label={t('auth.mfaSetupQr')} />
              <div className="flex flex-col gap-1 text-center">
                <p className="text-sm text-text-muted">{t('auth.mfaSetupSecret')}</p>
                <code className="font-mono text-base font-semibold break-all text-text">
                  {groupSecret(setup.secret)}
                </code>
              </div>
            </>
          )}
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
            {t(setup ? 'auth.mfaSetupAction' : 'auth.mfaAction')}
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
