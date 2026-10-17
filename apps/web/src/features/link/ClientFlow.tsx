import { lazy, Suspense, useEffect } from 'react';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { env } from '../../services/env.ts';
import { useLinkSession } from '../../app/hooks.ts';
import { ClientShell } from './ClientShell.tsx';
import { ConsentScreen } from './ConsentScreen.tsx';
import { injectLinkManifest, removeLinkManifest } from './manifest.ts';
import { PinScreen } from './PinScreen.tsx';

// Only an anamnesis link opens the form: its code loads on demand (finding A3). The service worker
// precaches all chunks, so the form also opens offline.
const AnamnesisShell = lazy(() =>
  import('./AnamnesisShell.tsx').then((m) => ({ default: m.AnamnesisShell })),
);

export interface ClientFlowProps {
  container: Container;
  token: string | null;
}

/** PIN -> consent (RN20) -> shell by link type. */
export function ClientFlow({ container, token }: ClientFlowProps) {
  const session = useLinkSession((s) => s.current());
  const selectToken = useLinkSession((s) => s.selectToken);
  const selected = useLinkSession((s) => s.token);

  useEffect(() => {
    if (token && selected !== token) selectToken(token);
  }, [token, selected, selectToken]);

  useEffect(() => {
    if (session) injectLinkManifest(env.apiUrl);
    else removeLinkManifest();
  }, [session]);

  if (!token) {
    return (
      <main
        id="main"
        className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4"
      >
        <EmptyState title={t('errors.LINK_INVALID')} />
      </main>
    );
  }

  if (!session || selected !== token) {
    return (
      <main
        id="main"
        className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-8"
      >
        <p className="text-center text-2xl font-bold text-primary">{t('app.name')}</p>
        <div className="rounded-card border border-border bg-surface-raised p-6 shadow-card">
          <PinScreen container={container} />
        </div>
      </main>
    );
  }

  if (session.consentRequired) {
    return (
      <main
        id="main"
        className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-8"
      >
        <div className="rounded-card border border-border bg-surface-raised p-6 shadow-card">
          <ConsentScreen container={container} trainerName={session.trainerName} />
        </div>
      </main>
    );
  }

  if (session.linkType === 'ANAMNESIS')
    return (
      <Suspense fallback={<Skeleton lines={4} />}>
        <AnamnesisShell container={container} token={token} />
      </Suspense>
    );
  return <ClientShell container={container} token={token} />;
}
