import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { NavBar, type NavItem } from '../../components/NavBar.tsx';
import { OfflineBanner } from '../../components/OfflineBanner.tsx';
import { t } from '../../i18n/index.ts';
import { useAuth, useSync } from '../../app/hooks.ts';
import { ImpersonationBanner } from '../admin/ImpersonationBanner.tsx';

export interface ShellProps {
  title: string;
  items: NavItem[];
  onLogout: () => void;
  children?: ReactNode;
}

/** Top bar + navigation (bottom on phones, side on desktop) + outlet. Shared by the trainer and admin areas. */
export function Shell({ title, items, onLogout, children }: ShellProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const name = useAuth((s) => s.user?.name ?? '');
  const sync = useSync();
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
        <main id="main" className="flex flex-1 flex-col px-4 py-2 md:px-0">
          {children ?? <Outlet />}
        </main>
      </div>
    </div>
  );
}
