import { t } from '../../i18n/index.ts';
import type { ServicePlansNav } from './nav.ts';

/** The back arrow of the plan pages: an anchor with the real href, routed without a page load. */
export function BackLink({ nav }: { nav: ServicePlansNav }) {
  return (
    <a
      href={nav.listHref}
      onClick={(e) => {
        e.preventDefault();
        nav.toList();
      }}
      aria-label={t('servicePlans.backToList')}
      className="inline-flex min-h-12 min-w-12 items-center justify-center text-xl text-text"
    >
      ←
    </a>
  );
}
