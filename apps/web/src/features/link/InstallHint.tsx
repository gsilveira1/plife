import { useEffect, useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { t } from '../../i18n/index.ts';
import {
  detectPlatform,
  dismissInstall,
  isStandalone,
  wasInstallDismissed,
  type InstallPlatform,
} from './install.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

export interface InstallHintProps {
  token: string;
  platform?: InstallPlatform;
}

/** Hint to add the client page to the home screen. Hidden when installed or dismissed. */
export function InstallHint({ token, platform = detectPlatform() }: InstallHintProps) {
  const [visible, setVisible] = useState(() => !isStandalone() && !wasInstallDismissed(token));
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (!visible) return null;

  function dismiss() {
    dismissInstall(token);
    setVisible(false);
  }

  return (
    <aside
      aria-label={t('a11y.installHint')}
      className="flex flex-col gap-2 rounded-card border border-border bg-primary-soft p-4 text-primary-soft-fg"
    >
      <p className="font-semibold">{t('link.installTitle')}</p>
      <p className="text-sm">
        {platform === 'ios' ? t('link.installIos') : t('link.installAndroid')}
      </p>
      <div className="flex gap-2">
        {prompt && (
          <Button
            size="md"
            onClick={() => {
              prompt
                .prompt()
                .catch((error: unknown) => console.warn('[install] prompt failed', error));
              setPrompt(null);
            }}
          >
            {t('link.installTitle')}
          </Button>
        )}
        <Button variant="ghost" onClick={dismiss}>
          {t('link.installDismiss')}
        </Button>
      </div>
    </aside>
  );
}
