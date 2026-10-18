import { lazy, Suspense, useEffect, useState, type MouseEvent } from 'react';
import { EmptyState } from '../../components/EmptyState.tsx';
import { NavBar, type NavItem } from '../../components/NavBar.tsx';
import { OfflineBanner } from '../../components/OfflineBanner.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import { discard, flush } from '../../offline/outbox.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { useLinkSession, useSync } from '../../app/hooks.ts';
import { OfflineMediaNotice } from '../exercise-media/offline/OfflineMediaNotice.tsx';
import { useMediaPredownload } from '../exercise-media/offline/useMediaPredownload.ts';
import { clearLinkCaches } from './cache.ts';
import { HistoryTab } from './HistoryTab.tsx';
import { InstallHint } from './InstallHint.tsx';
import { usePersistAfterInstall } from './usePersistAfterInstall.ts';
import { linkSheetQueryKey, useLinkSheet } from './useLinkSheet.ts';
import { WorkoutTab } from './WorkoutTab.tsx';

export { linkSheetQueryKey };

export interface ClientShellProps {
  container: Container;
  token: string;
}

/** Tabs of the client page. The browser URL stays on `/l/<token>` (the installed PWA scope). */
export type ClientTab = '/' | '/history' | '/assessments';

// Only clients with an assessment entitlement open this tab: its code loads on demand (finding A3).
const AssessmentsTab = lazy(() =>
  import('./AssessmentsTab.tsx').then((m) => ({ default: m.AssessmentsTab })),
);

function TabContent({ tab, container, token }: ClientShellProps & { tab: ClientTab }) {
  if (tab === '/history') return <HistoryTab container={container} token={token} />;
  if (tab === '/assessments')
    return (
      <Suspense fallback={<Skeleton lines={4} />}>
        <AssessmentsTab container={container} />
      </Suspense>
    );
  return <WorkoutTab container={container} token={token} />;
}

/**
 * Shell of the client page with the tabs Treino, Histórico, Avaliações (RN35). The tabs are local
 * state, not a router: the page has three fixed views, and a router costs about 20 KB of gzipped
 * JavaScript on the client page (finding A3).
 */
export function ClientShell({ container, token }: ClientShellProps) {
  const session = useLinkSession((s) => s.current());
  const leave = useLinkSession((s) => s.leave);
  const sync = useSync();
  const sheet = useLinkSheet(container, token);
  const [pathname, setPathname] = useState<ClientTab>('/');
  const lastSyncAt = useSync((s) => s.lastSyncAt);
  const lastSent = useSync((s) => s.lastResult?.sent ?? 0);
  // Section 15.5: the media of the active sheet goes to the offline cache in the background.
  const media = useMediaPredownload({
    // Undefined while the sheet loads; null only when the server says that there is no active sheet.
    sheet: sheet.data ? sheet.data.sheet : undefined,
    workoutOfDayId: sheet.data?.nextWorkoutId ?? null,
    online: sync.online,
    telemetry: container.telemetry,
  });
  usePersistAfterInstall(container.telemetry);

  // Stale sheet after a sync (section 6.3): a flush that sent writes refreshes the sheet and the history.
  useEffect(() => {
    if (lastSyncAt && lastSent > 0) {
      void container.queryClient.invalidateQueries({ queryKey: ['link'] });
    }
  }, [lastSyncAt, lastSent, container.queryClient]);

  const leavePage = () => {
    void clearLinkCaches();
    container.queryClient.removeQueries({ queryKey: ['link'] });
    leave();
  };

  const entitlements = sheet.data?.entitlements;
  const showAssessments = entitlements
    ? entitlements.POSTURE_ASSESSMENT || entitlements.SKINFOLD_ASSESSMENT
    : false;
  // Without the entitlement, the assessments tab does not exist: show the workout tab.
  const visibleTab: ClientTab = pathname === '/assessments' && !showAssessments ? '/' : pathname;
  const items: NavItem[] = [
    { to: '/', label: t('nav.workout') },
    { to: '/history', label: t('nav.history') },
    ...(showAssessments ? [{ to: '/assessments', label: t('nav.assessments') }] : []),
  ];

  const lastResult = sync.lastResult;
  const blockedEntry = lastResult && lastResult.status === 'blocked' ? lastResult.entryId : null;
  const runFlush = () => void sync.runFlush(flush, { http: container.http, scope: 'link' });

  return (
    <div className="flex min-h-dvh flex-col pb-20 md:pb-0">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-card focus:bg-surface-raised focus:p-2"
      >
        {t('common.skipToContent')}
      </a>
      <header className="flex items-center justify-between gap-3 border-b border-border bg-surface-raised px-4 py-3">
        <div>
          <p className="font-bold text-text">
            {t('link.helloClient', { name: session?.client.firstName ?? '' })}
          </p>
          <p className="text-xs text-text-muted">
            {t('link.trainerLabel', { name: session?.trainerName ?? '' })}
          </p>
        </div>
        <button
          type="button"
          onClick={leavePage}
          className="min-h-10 rounded-card px-2 text-sm font-medium text-text-muted underline"
        >
          {t('link.leave')}
        </button>
      </header>
      <OfflineBanner
        online={sync.online}
        status={sync.status}
        pendingCount={sync.pendingCount}
        errorMessage={lastResult && 'code' in lastResult ? tError(lastResult.code) : undefined}
        onRetry={runFlush}
        onDiscard={
          blockedEntry
            ? () => {
                discard(blockedEntry, {
                  owner: container.syncStore.getState().outboxOwner(),
                  telemetry: container.telemetry,
                })
                  .then(runFlush)
                  .catch((error: unknown) => {
                    container.telemetry.trackError(error, { component: 'ClientShell.discard' });
                    container.uiStore.getState().pushToast(t('common.unknownError'), 'error');
                  });
              }
            : undefined
        }
      />
      <main id="main" className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-4 px-4 py-4">
        <InstallHint token={token} />
        {sheet.isPending && <Skeleton lines={4} />}
        {sheet.isError && (
          <EmptyState
            title={isHttpError(sheet.error) ? tError(sheet.error.code) : t('common.networkError')}
          />
        )}
        {sheet.data && sheet.data.sheet === null && (
          <EmptyState
            icon="🏋️"
            title={t('link.noActiveSheetTitle')}
            body={t('link.noActiveSheetBody')}
          />
        )}
        {sheet.data && sheet.data.sheet !== null && visibleTab === '/' && (
          <OfflineMediaNotice state={media.state} onDownloadAll={media.downloadAll} />
        )}
        {sheet.data && sheet.data.sheet !== null && (
          <TabContent tab={visibleTab} container={container} token={token} />
        )}
        <footer className="mt-auto pt-4 text-center text-xs text-text-muted">
          {/* A new tab: the running workout of this page stays open (section 8.3 credit). */}
          <a href="/sobre" target="_blank" rel="noopener" className="underline">
            {/* R-W16: the link opens a new window. */}
            {t('media.about')} <span className="sr-only">{t('media.opensNewWindow')}</span>
          </a>
        </footer>
      </main>
      <NavBar
        items={items}
        currentPath={visibleTab}
        renderLink={(item, active, className) => (
          <a
            href={`#${item.to}`}
            aria-current={active ? 'page' : undefined}
            className={className}
            onClick={(event: MouseEvent<HTMLAnchorElement>) => {
              event.preventDefault();
              setPathname(item.to as ClientTab);
            }}
          >
            {item.label}
          </a>
        )}
      />
    </div>
  );
}
