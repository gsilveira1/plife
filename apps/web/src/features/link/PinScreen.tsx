import { useEffect, useRef, useState } from 'react';
import { focusProgrammatically } from '../../components/focus.ts';
import { Button } from '../../components/Button.tsx';
import { PinInput } from '../../components/PinInput.tsx';
import { formatDuration, t, tError } from '../../i18n/index.ts';
import { isHttpError, isNetworkError } from '../../services/http.ts';
import type { Container } from '../../services/container.ts';
import { useLinkSession } from '../../app/hooks.ts';

export interface PinScreenProps {
  container: Container;
}

/** PIN entry (RN14) and the lock message with the remaining time (RN15). */
export function PinScreen({ container }: PinScreenProps) {
  const status = useLinkSession((s) => s.status);
  const remainingAttempts = useLinkSession((s) => s.remainingAttempts);
  const lockRemainingMs = useLinkSession((s) => s.lockRemainingMs);
  const selectToken = useLinkSession((s) => s.selectToken);
  const token = useLinkSession((s) => s.token);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [remainingMs, setRemainingMs] = useState(lockRemainingMs());
  /** Text of the polite region. It changes once per lock, so the countdown is not spoken each second. */
  const [announcement, setAnnouncement] = useState('');
  const [seenStatus, setSeenStatus] = useState(status);
  const lockTitleRef = useRef<HTMLHeadingElement>(null);
  const previousStatus = useRef(status);
  if (status !== seenStatus) {
    setSeenStatus(status);
    setAnnouncement(
      status === 'locked'
        ? t('link.pinLockedAnnouncement', { time: formatDuration(lockRemainingMs() / 1000) })
        : '',
    );
  }

  // The lock view replaces the PIN form: move the focus to its title (the form had the focus).
  useEffect(() => {
    if (status === 'locked' && previousStatus.current !== 'locked')
      focusProgrammatically(lockTitleRef.current);
    previousStatus.current = status;
  }, [status]);

  useEffect(() => {
    if (status !== 'locked') return;
    const timer = setInterval(() => {
      const ms = lockRemainingMs();
      setRemainingMs(ms);
      if (ms <= 0 && token) selectToken(token);
    }, 1000);
    return () => clearInterval(timer);
  }, [status, lockRemainingMs, selectToken, token]);

  async function submit(value: string) {
    setError(null);
    try {
      await container.linkSessionStore.getState().unlock(value);
    } catch (err) {
      setPin('');
      if (isHttpError(err, 'PIN_LOCKED')) {
        setRemainingMs(lockRemainingMs());
        return;
      }
      if (isHttpError(err, 'PIN_INVALID')) {
        const remaining = container.linkSessionStore.getState().remainingAttempts;
        setError(
          remaining === null
            ? t('errors.PIN_INVALID_SHORT')
            : t('errors.PIN_INVALID', { remaining }),
        );
        return;
      }
      if (isHttpError(err)) {
        setError(tError(err.code));
        if (err.status >= 500) container.telemetry.trackError(err, { component: 'PinScreen' });
        return;
      }
      if (isNetworkError(err)) {
        setError(t('common.networkError'));
        return;
      }
      container.telemetry.trackError(err, { component: 'PinScreen' });
      setError(t('common.unknownError'));
    }
  }

  const liveRegion = (
    <p role="status" className="sr-only">
      {announcement}
    </p>
  );

  if (status === 'locked') {
    return (
      <>
        {liveRegion}
        <section
          aria-labelledby="lock-title"
          className="flex flex-col items-center gap-4 text-center"
        >
          <h1 id="lock-title" ref={lockTitleRef} className="text-xl font-bold text-text">
            {t('link.pinLockedTitle')}
          </h1>
          {/* The countdown is outside the live region: the status above speaks the lock once. */}
          <p className="text-text-muted">
            {t('link.pinLockedBody', { time: formatDuration(remainingMs / 1000) })}
          </p>
          <p className="text-sm text-text-muted">{t('link.pinLockedHint')}</p>
        </section>
      </>
    );
  }

  return (
    <>
      {liveRegion}
      <section aria-labelledby="pin-title" className="flex flex-col items-center gap-6 text-center">
        <div>
          <h1 id="pin-title" className="text-xl font-bold text-text">
            {t('link.pinTitle')}
          </h1>
          <p className="text-sm text-text-muted">{t('link.pinSubtitle')}</p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (pin.length === 6) void submit(pin);
          }}
          className="flex w-full flex-col items-center gap-6"
        >
          <PinInput
            value={pin}
            onChange={setPin}
            onComplete={(v) => void submit(v)}
            disabled={status === 'unlocking'}
            error={error ?? undefined}
          />
          {remainingAttempts !== null && !error && (
            <p className="text-sm text-text-muted">
              {t('errors.PIN_INVALID', { remaining: remainingAttempts })}
            </p>
          )}
          <Button
            type="submit"
            size="lg"
            block
            loading={status === 'unlocking'}
            loadingLabel={t('link.pinChecking')}
            disabled={pin.length !== 6}
          >
            {t('link.pinAction')}
          </Button>
        </form>
      </section>
    </>
  );
}
