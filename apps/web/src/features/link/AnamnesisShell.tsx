import { EmptyState } from '../../components/EmptyState.tsx';
import { t } from '../../i18n/index.ts';
import { useLinkSession } from '../../app/hooks.ts';

/** Shell of an anamnesis link (RN19). Wave 2 fills the form; the draft store already persists answers. */
export function AnamnesisShell() {
  const session = useLinkSession((s) => s.current());
  const leave = useLinkSession((s) => s.leave);
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-border bg-surface-raised px-4 py-3">
        <div>
          <p className="font-bold text-text">{t('link.anamnesisTitle')}</p>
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
        <p className="text-sm text-text-muted">{t('link.anamnesisBody')}</p>
        <EmptyState title={t('common.comingSoon')} body={t('common.comingSoonBody')} />
      </main>
    </div>
  );
}
