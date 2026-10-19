import type { ReactNode } from 'react';
import { cn } from '../utils/cn.ts';
import { t } from '../i18n/index.ts';

export interface NavItem {
  to: string;
  label: string;
  icon?: ReactNode;
  /**
   * P2-W1: `side` shows the item only in the side bar (md and wider), and `bottom` only in the bottom bar
   * of a phone. Without it, the item shows in the two bars.
   */
  only?: 'bottom' | 'side';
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

/**
 * P2-W7: the path of the one active item. When two items match (`/account` and `/account/plans`), the
 * longest path wins, so only one link gets `aria-current="page"`. The shortest path matches only exactly.
 */
export function activeItemPath(currentPath: string, items: readonly NavItem[]): string | undefined {
  const shortest = items.reduce(
    (min, i) => (i.to.length < min.length ? i.to : min),
    items[0]?.to ?? '',
  );
  let active: string | undefined;
  for (const item of items) {
    if (!isActivePath(currentPath, item.to, item.to === shortest)) continue;
    if (active === undefined || item.to.length > active.length) active = item.to;
  }
  return active;
}

const ONLY_CLASS: Record<NonNullable<NavItem['only']>, string> = {
  bottom: 'md:hidden',
  side: 'hidden md:block',
};

/** Navigation of a shell. Bottom bar on phones (one-hand use), side bar on wider screens. */
export function NavBar({ items, currentPath, renderLink, placement = 'bottom' }: NavBarProps) {
  const activePath = activeItemPath(currentPath, items);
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
          const active = item.to === activePath;
          return (
            <li
              key={item.to}
              className={cn(
                placement === 'bottom' && 'flex-1 md:flex-none',
                placement === 'bottom' && item.only && ONLY_CLASS[item.only],
              )}
            >
              {renderLink(
                item,
                active,
                cn(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-center text-xs font-medium md:min-h-11 md:flex-row md:justify-start md:gap-3 md:rounded-card md:px-3 md:text-left md:text-sm',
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
