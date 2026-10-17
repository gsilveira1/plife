import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '../components/Button.tsx';
import { t } from '../i18n/index.ts';
import type { Telemetry } from '../services/telemetry.ts';

export interface ErrorBoundaryProps {
  telemetry: Telemetry;
  children: ReactNode;
}

interface State {
  ref: string | null;
}

/** Catches render errors, reports them to telemetry, and shows a pt-BR message with a reference. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  override state: State = { ref: null };

  static getDerivedStateFromError(): Partial<State> {
    return { ref: 'pending' };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    const ref = this.props.telemetry.trackError(error, { component: 'ErrorBoundary' });
    console.error('[ErrorBoundary]', info.componentStack);
    this.setState({ ref });
  }

  override render(): ReactNode {
    if (this.state.ref === null) return this.props.children;
    return (
      <div role="alert" className="mx-auto flex max-w-md flex-col gap-4 p-6 text-center">
        <h1 className="text-xl font-bold text-text">{t('errors.boundaryTitle')}</h1>
        <p className="text-text-muted">{t('errors.boundaryBody')}</p>
        {this.state.ref !== 'pending' && (
          <p className="text-xs text-text-muted">
            {t('errors.boundaryReference', { ref: this.state.ref })}
          </p>
        )}
        <Button onClick={() => window.location.reload()}>{t('common.reload')}</Button>
      </div>
    );
  }
}
