import type { ReactNode } from 'react';
import { t } from '../../i18n/index.ts';

export interface AuthCardProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}

/** Centered card of the public auth pages. */
export function AuthCard({ title, subtitle, children, footer }: AuthCardProps) {
  return (
    <main
      id="main"
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-8"
    >
      <div className="text-center">
        <a href="/" className="text-2xl font-bold text-primary">
          {t('app.name')}
        </a>
      </div>
      <section
        aria-labelledby="auth-title"
        className="flex flex-col gap-5 rounded-card border border-border bg-surface-raised p-6 shadow-card"
      >
        <div>
          <h1 id="auth-title" className="text-xl font-bold text-text">
            {title}
          </h1>
          {subtitle && <p className="text-sm text-text-muted">{subtitle}</p>}
        </div>
        {children}
      </section>
      {footer && <div className="text-center text-sm text-text-muted">{footer}</div>}
    </main>
  );
}
