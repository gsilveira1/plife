import { Button } from './Button.tsx';
import { t } from '../i18n/index.ts';

export interface UpdateAvailableBannerProps {
  visible: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}

/** "Nova versão disponível" prompt of the service worker (section 6.3). */
export function UpdateAvailableBanner({
  visible,
  onUpdate,
  onDismiss,
}: UpdateAvailableBannerProps) {
  if (!visible) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-4 top-4 z-50 mx-auto flex max-w-md flex-col gap-2 rounded-card border border-border bg-surface-raised p-4 shadow-card"
    >
      <p className="font-semibold text-text">{t('pwa.updateTitle')}</p>
      <p className="text-sm text-text-muted">{t('pwa.updateBody')}</p>
      <div className="flex gap-2">
        <Button onClick={onUpdate}>{t('pwa.updateAction')}</Button>
        <Button variant="ghost" onClick={onDismiss}>
          {t('common.later')}
        </Button>
      </div>
    </div>
  );
}
