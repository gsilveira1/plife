import { useState, type FormEvent } from 'react';
import { Button } from '../../components/Button.tsx';
import { t, tError } from '../../i18n/index.ts';
import { isHttpError, isNetworkError } from '../../services/http.ts';
import type { Container } from '../../services/container.ts';
import { TERMS_VERSION } from '../auth/validation.ts';

export interface ConsentScreenProps {
  container: Container;
  trainerName: string;
}

/** RN20: terms of use and consent for health data on the first opening of a link. */
export function ConsentScreen({ container, trainerName }: ConsentScreenProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [terms, setTerms] = useState(false);
  const [health, setHealth] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!terms || !health) {
      setError(t('errors.CONSENT_REQUIRED'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await container.linkSessionStore.getState().consent(TERMS_VERSION);
    } catch (err) {
      if (isHttpError(err)) {
        setError(tError(err.code));
        if (err.status >= 500) container.telemetry.trackError(err, { component: 'ConsentScreen' });
      } else if (isNetworkError(err)) {
        setError(t('common.networkError'));
      } else {
        container.telemetry.trackError(err, { component: 'ConsentScreen' });
        setError(t('common.unknownError'));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="consent-title" className="flex flex-col gap-5">
      <div>
        <h1 id="consent-title" className="text-xl font-bold text-text">
          {t('link.consentTitle')}
        </h1>
        <p className="text-sm text-text-muted">{t('link.consentBody')}</p>
        <p className="text-sm text-text-muted">{t('link.trainerLabel', { name: trainerName })}</p>
      </div>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <label className="flex items-start gap-3 rounded-card border border-border bg-surface-raised p-3 text-sm text-text">
          <input
            type="checkbox"
            checked={terms}
            onChange={(e) => setTerms(e.target.checked)}
            className="mt-1 size-5 accent-primary"
          />
          <span>{t('link.consentTerms')}</span>
        </label>
        <label className="flex items-start gap-3 rounded-card border border-border bg-surface-raised p-3 text-sm text-text">
          <input
            type="checkbox"
            checked={health}
            onChange={(e) => setHealth(e.target.checked)}
            className="mt-1 size-5 accent-primary"
          />
          <span>{t('link.consentHealth')}</span>
        </label>
        {error && (
          <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" block loading={busy} loadingLabel={t('link.consentSaving')}>
          {t('link.consentAction')}
        </Button>
      </form>
    </section>
  );
}
