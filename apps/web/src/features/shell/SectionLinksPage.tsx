import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { NavItem } from '../../components/NavBar.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';

export interface SectionLinksPageProps {
  title: string;
  links: NavItem[];
  children?: ReactNode;
}

/**
 * P2-W1: a page with links to the sections that are not in the bottom bar (the "Conta" page of the
 * trainer and the "Mais" page of the admin console). A phone bar has room for six items only.
 */
export function SectionLinksPage({ title, links, children }: SectionLinksPageProps) {
  return (
    <>
      <PageHeader title={title} />
      {links.length > 0 && (
        <ul className="mb-4 flex max-w-lg flex-col gap-2">
          {links.map((link) => (
            <li key={link.to}>
              <Link
                to={link.to}
                className="flex min-h-12 items-center rounded-card border border-border bg-surface-raised px-4 font-medium text-primary underline-offset-4 shadow-card hover:underline"
              >
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {children}
    </>
  );
}
