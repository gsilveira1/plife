import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { formatDuration, t } from '../../i18n/index.ts';

export interface RestTimerProps {
  /** Epoch milliseconds when the rest ends. Null hides the timer. */
  until: number | null;
  onFinish: () => void;
  onSkip: () => void;
  now?: () => number;
  vibrate?: (pattern: number[]) => void;
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

const defaultNow = () => Date.now();

function defaultVibrate(pattern: number[]): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(pattern);
  }
}

/**
 * Rest countdown after a set (section 6.1). Vibrates when available.
 * The visible countdown is not a live region (a screen reader would speak each second). A polite
 * status region stays mounted and announces only two events: the start and the end of the rest.
 */
export function RestTimer({
  until,
  onFinish,
  onSkip,
  now = defaultNow,
  vibrate = defaultVibrate,
}: RestTimerProps) {
  // The clock of the display. Reset during render when a new rest starts (no setState in the effect).
  const [tickAt, setTickAt] = useState(() => now());
  const [seenUntil, setSeenUntil] = useState(until);
  const [announcement, setAnnouncement] = useState('');
  const finishedText = t('training.restFinished');
  if (until !== seenUntil) {
    const at = now();
    setSeenUntil(until);
    setTickAt(at);
    if (until !== null) {
      setAnnouncement(t('training.restStarted', { time: formatDuration((until - at) / 1000) }));
    } else if (announcement !== finishedText) {
      // A skip clears the start message. The end message stays until the next rest.
      setAnnouncement('');
    }
  }
  const remaining = until === null ? 0 : until - tickAt;
  /** The `until` value whose end was already announced: a re-render never fires it twice. */
  const firedFor = useRef<number | null>(null);

  useEffect(() => {
    if (until === null) return;
    const handle = setInterval(() => {
      const at = now();
      setTickAt(at);
      if (until - at <= 0) {
        clearInterval(handle);
        if (firedFor.current === until) return;
        firedFor.current = until;
        setAnnouncement(t('training.restFinished'));
        vibrate([200, 100, 200]);
        onFinish();
      }
    }, 1000);
    return () => clearInterval(handle);
  }, [until, now, vibrate, onFinish]);

  return (
    <>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {until !== null && (
        <div
          role="timer"
          aria-live="off"
          aria-label={t('training.restTitle')}
          className="flex items-center justify-between gap-3 rounded-card border border-border bg-primary-soft px-4 py-3 text-primary-soft-fg"
        >
          <div>
            <p className="text-sm font-medium">{t('training.restTitle')}</p>
            <p className="text-3xl font-bold tabular-nums">
              <span aria-hidden="true">{formatCountdown(remaining)}</span>
              <span className="sr-only">
                {t('training.restRemaining', { time: formatDuration(Math.ceil(remaining / 1000)) })}
              </span>
            </p>
          </div>
          <Button variant="secondary" onClick={onSkip}>
            {t('training.restSkip')}
          </Button>
        </div>
      )}
    </>
  );
}
