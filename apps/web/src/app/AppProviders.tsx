import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ToastRegion } from '../components/Toast.tsx';
import { UpdateAvailableBanner } from '../components/UpdateAvailableBanner.tsx';
import type { Container } from '../services/container.ts';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { useUi } from './hooks.ts';

function GlobalUi() {
  const toasts = useUi((s) => s.toasts);
  const dismissToast = useUi((s) => s.dismissToast);
  const updateAvailable = useUi((s) => s.updateAvailable);
  const applyUpdate = useUi((s) => s.applyUpdate);
  const dismissUpdate = useUi((s) => s.dismissUpdate);
  return (
    <>
      <UpdateAvailableBanner
        visible={updateAvailable}
        onUpdate={() => void applyUpdate()}
        onDismiss={dismissUpdate}
      />
      <ToastRegion toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export interface AppProvidersProps {
  container: Container;
  children: ReactNode;
}

/** Error boundary, TanStack Query, and the global UI (toasts, update prompt) of an island. */
export function AppProviders({ container, children }: AppProvidersProps) {
  return (
    <ErrorBoundary telemetry={container.telemetry}>
      <QueryClientProvider client={container.queryClient}>
        {children}
        <GlobalUi />
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
