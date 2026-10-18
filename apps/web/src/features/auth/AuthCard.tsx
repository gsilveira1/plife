import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { focusProgrammatically } from '../../components/focus.ts';
import { t } from '../../i18n/index.ts';

export interface AuthCardProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  /**
   * Moves the focus to the heading when the card appears (a new view after an action, for example the
   * "Confira seu e-mail" state or an invalid link). WCAG 2.4.3: the screen reader reads the new view.
   */
  focusTitle?: boolean;
}

/** Centered card of the public auth pages. */
export function AuthCard({ title, subtitle, children, footer, focusTitle = false }: AuthCardProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  // A layout effect: the focus moves at the commit of the new view, before the browser paints it.
  useLayoutEffect(() => {
    if (focusTitle) focusProgrammatically(titleRef.current);
  }, [focusTitle]);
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
          <h1
            ref={titleRef}
            id="auth-title"
            className="text-xl font-bold text-text focus:outline-none"
          >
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
