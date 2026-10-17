import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { useLinkSession } from '../../app/hooks.ts';
import { AnamnesisForm } from '../anamnesis/client/AnamnesisForm.tsx';

export interface AnamnesisShellProps {
  container: Container;
  token: string;
}

/** Shell of an anamnesis link (RN19): header plus the form with the local draft. */
export function AnamnesisShell({ container, token }: AnamnesisShellProps) {
  const session = useLinkSession((s) => s.current());
  const leave = useLinkSession((s) => s.leave);
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-card focus:bg-surface-raised focus:p-2"
      >
        {t('common.skipToContent')}
      </a>
      <header className="flex items-center justify-between gap-3 border-b border-border bg-surface-raised px-4 py-3">
        <div>
          <h1 className="font-bold text-text">{t('link.anamnesisTitle')}</h1>
          <p className="text-xs text-text-muted">
            {t('link.trainerLabel', { name: session?.trainerName ?? '' })}
          </p>
        </div>
        <button
          type="button"
          onClick={leave}
          className="min-h-10 rounded-card px-2 text-sm font-medium text-text-muted underline"
        >
          {t('link.leave')}
        </button>
      </header>
      <main id="main" className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-4 px-4 py-4">
        <AnamnesisForm container={container} token={token} />
      </main>
    </div>
  );
}
