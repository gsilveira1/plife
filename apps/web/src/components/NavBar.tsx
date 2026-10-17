import type { ReactNode } from 'react';
import { cn } from '../utils/cn.ts';
import { t } from '../i18n/index.ts';

export interface NavItem {
  to: string;
  label: string;
  icon?: ReactNode;
}

export interface NavBarProps {
  items: NavItem[];
  currentPath: string;
  /** Renders a link. The router of the island provides it so the NavBar stays router-agnostic. */
  renderLink: (item: NavItem, active: boolean, className: string) => ReactNode;
  /** `bottom` (phone thumb zone) or `side` (desktop). */
  placement?: 'bottom' | 'side';
}

export function isActivePath(currentPath: string, to: string, root: boolean): boolean {
  if (root) return currentPath === to || currentPath === `${to}/`;
  return currentPath === to || currentPath.startsWith(`${to}/`);
}

/** Navigation of a shell. Bottom bar on phones (one-hand use), side bar on wider screens. */
export function NavBar({ items, currentPath, renderLink, placement = 'bottom' }: NavBarProps) {
  const shortest = items.reduce(
    (min, i) => (i.to.length < min.length ? i.to : min),
    items[0]?.to ?? '',
  );
  return (
    <nav
      aria-label={t('nav.primary')}
      className={cn(
        placement === 'bottom'
          ? 'fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface-raised pb-[env(safe-area-inset-bottom)] md:static md:border-0 md:bg-transparent md:pb-0'
          : 'border-b border-border bg-surface-raised',
      )}
    >
      <ul
        className={cn(
          'flex',
          placement === 'bottom'
            ? 'justify-around md:flex-col md:justify-start md:gap-1'
            : 'gap-1 overflow-x-auto',
        )}
      >
        {items.map((item) => {
          const active = isActivePath(currentPath, item.to, item.to === shortest);
          return (
            <li key={item.to} className={cn(placement === 'bottom' && 'flex-1 md:flex-none')}>
              {renderLink(
                item,
                active,
                cn(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 px-2 text-xs font-medium md:min-h-11 md:flex-row md:justify-start md:gap-3 md:rounded-card md:px-3 md:text-sm',
                  active
                    ? 'text-primary md:bg-primary-soft md:text-primary-soft-fg'
                    : 'text-text-muted hover:text-text',
                ),
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
