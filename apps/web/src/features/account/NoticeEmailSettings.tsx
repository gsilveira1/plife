import { useId } from 'react';
import { Button } from '../../components/Button.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import { getContainer, type Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { cn } from '../../utils/cn.ts';
import { useProfile, useSetUrgentNoticeEmail } from './api.ts';

export interface NoticeEmailSettingsProps {
  container?: Container;
}

/**
 * Notices plan, step 6: the switch "Avisos urgentes por e-mail" of the "Conta" page. A real button with
 * `role="switch"`: Tab gives it the focus, and Space or Enter toggles it. The state is text and position,
 * never color alone. The focus stays on the switch after the save.
 */
export function NoticeEmailSettings({ container = getContainer() }: NoticeEmailSettingsProps) {
  const profile = useProfile(container);
  const setEmail = useSetUrgentNoticeEmail(container);
  const switchId = useId();
  const hintId = useId();
  const titleId = useId();

  async function toggle(next: boolean, name: string) {
    try {
      await setEmail.mutateAsync({ name, urgentNoticeEmail: next });
      container.uiStore
        .getState()
        .pushToast(t(next ? 'accountSettings.savedOn' : 'accountSettings.savedOff'), 'success');
    } catch (error) {
      container.uiStore
        .getState()
        .pushToast(isHttpError(error) ? tError(error.code) : t('common.unknownError'), 'error');
    }
  }

  return (
    <section
      aria-labelledby={titleId}
      className="flex max-w-lg flex-col gap-3 rounded-card border border-border bg-surface-raised p-4 shadow-card"
    >
      <h2 id={titleId} className="text-lg font-semibold text-text">
        {t('accountSettings.noticeEmailTitle')}
      </h2>
      {profile.isPending && <Skeleton lines={2} />}
      {profile.isError && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-text-muted">{t('accountSettings.loadError')}</p>
          <Button variant="secondary" onClick={() => void profile.refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}
      {profile.data && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <button
              id={switchId}
              type="button"
              role="switch"
              aria-checked={profile.data.urgentNoticeEmail}
              aria-describedby={hintId}
              aria-busy={setEmail.isPending || undefined}
              aria-disabled={setEmail.isPending || undefined}
              data-testid="urgent-notice-email-switch"
              onClick={() => {
                // No `disabled` attribute: it would move the keyboard focus out of the switch.
                if (setEmail.isPending) return;
                const data = profile.data;
                void toggle(!data.urgentNoticeEmail, data.name);
              }}
              className={cn(
                'inline-flex min-h-11 min-w-14 items-center rounded-full border border-border-strong p-1 transition-colors',
                'aria-disabled:cursor-wait aria-disabled:opacity-60',
                profile.data.urgentNoticeEmail
                  ? 'justify-end bg-success'
                  : 'justify-start bg-surface-sunken',
              )}
            >
              <span
                aria-hidden="true"
                className="size-8 rounded-full bg-surface-raised shadow-card"
              />
            </button>
            <label htmlFor={switchId} className="text-sm font-medium text-text">
              {t('accountSettings.noticeEmailLabel')}
            </label>
            <span className="text-sm font-semibold text-text" aria-hidden="true">
              {setEmail.isPending
                ? t('accountSettings.saving')
                : profile.data.urgentNoticeEmail
                  ? t('accountSettings.on')
                  : t('accountSettings.off')}
            </span>
          </div>
          <p id={hintId} className="text-sm text-text-muted">
            {t('accountSettings.noticeEmailHint')}
          </p>
        </div>
      )}
    </section>
  );
}
