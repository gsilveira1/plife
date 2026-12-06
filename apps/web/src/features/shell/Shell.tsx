import { Link, Outlet, useRouter, useRouterState } from '@tanstack/react-router';
import { useEffect, useRef, type ReactNode } from 'react';
import { focusProgrammatically } from '../../components/focus.ts';
import { NavBar, type NavItem } from '../../components/NavBar.tsx';
import { OfflineBanner } from '../../components/OfflineBanner.tsx';
import { t } from '../../i18n/index.ts';
import { useAuth, useSync } from '../../app/hooks.ts';
import { getContainer } from '../../services/container.ts';
import { ImpersonationBanner } from '../admin/ImpersonationBanner.tsx';
import { NoticeBell } from '../notices/NoticeBell.tsx';

export interface ShellProps {
  title: string;
  items: NavItem[];
  onLogout: () => void;
  children?: ReactNode;
}

/**
 * After a route change: moves the focus to the `h1` of `main` (or to `main` when the page has no `h1` yet)
 * and keeps `document.title` equal to "<h1> · PersonalLife". A lazy page renders its `h1` later, so a
 * mutation observer moves the focus from `main` to the `h1` when it appears (WCAG 2.4.2, 2.4.3).
 */
export function useRouteFocusAndTitle(areaTitle: string) {
  const router = useRouter();
  const mainRef = useRef<HTMLElement>(null);
  const headingPending = useRef(false);

  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    const appName = t('app.name');
    const sync = () => {
      const heading = main.querySelector('h1');
      const text = heading?.textContent?.trim();
      const next = `${text || areaTitle} · ${appName}`;
      if (document.title !== next) document.title = next;
      if (heading && headingPending.current && document.activeElement === main) {
        headingPending.current = false;
        focusProgrammatically(heading);
      }
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(main, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [areaTitle]);

  // `onRendered` fires after the new route is in the DOM. The first render is not a navigation.
  useEffect(
    () =>
      router.subscribe('onRendered', (event) => {
        if (!event.pathChanged || !event.fromLocation) return;
        const main = mainRef.current;
        const heading = main?.querySelector('h1');
        headingPending.current = !heading;
        focusProgrammatically(heading ?? main);
      }),
    [router],
  );

  return mainRef;
}

/** Top bar + navigation (bottom on phones, side on desktop) + outlet. Shared by the trainer and admin areas. */
export function Shell({ title, items, onLogout, children }: ShellProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const name = useAuth((s) => s.user?.name ?? '');
  const sync = useSync();
  // Notices belong to a user of a tenant. The admin area and a session with no tenant have no bell.
  const hasTenant = useAuth((s) => Boolean(s.user?.tenantId));
  const showNotices = hasTenant && getContainer().surface === 'trainer';
  const mainRef = useRouteFocusAndTitle(title);
  return (
    <div className="flex min-h-dvh flex-col pb-20 md:pb-0">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-card focus:bg-surface-raised focus:p-2"
      >
        {t('common.skipToContent')}
      </a>
      <header className="flex items-center justify-between gap-3 border-b border-border bg-surface-raised px-4 py-3">
        <div className="flex items-baseline gap-2">
          <span className="text-lg font-bold text-primary">{t('app.name')}</span>
          <span className="text-sm text-text-muted">{title}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-text-muted sm:inline">
            {t('trainer.welcome', { name })}
          </span>
          {showNotices && <NoticeBell />}
          <button
            type="button"
            onClick={onLogout}
            className="min-h-10 rounded-card px-2 text-sm font-medium text-text underline"
          >
            {t('common.logout')}
          </button>
        </div>
      </header>
      <OfflineBanner online={sync.online} status={sync.status} pendingCount={sync.pendingCount} />
      <ImpersonationBanner />
      <div className="mx-auto flex w-full max-w-6xl flex-1 md:grid md:grid-cols-[220px_1fr] md:gap-6 md:px-4">
        <div className="md:py-4">
          <NavBar
            items={items}
            currentPath={pathname}
            renderLink={(item, active, className) => (
              <Link to={item.to} aria-current={active ? 'page' : undefined} className={className}>
                {item.label}
              </Link>
            )}
          />
        </div>
        <main
          ref={mainRef}
          id="main"
          tabIndex={-1}
          className="flex flex-1 flex-col px-4 py-2 outline-none md:px-0"
        >
          {children ?? <Outlet />}
          <footer className="mt-auto py-4 text-center text-xs text-text-muted">
            {/* Section 8.3: the "Sobre" page has the credit of the exercise library. */}
            <a href="/sobre" className="underline">
              {t('media.about')}
            </a>
          </footer>
        </main>
      </div>
    </div>
  );
}
