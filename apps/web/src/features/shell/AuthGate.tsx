import { useEffect, type ReactNode } from 'react';
import { Skeleton } from '../../components/Skeleton.tsx';
import type { Container } from '../../services/container.ts';
import { loginUrl } from '../../routes/guards.ts';
import { useAuth } from '../../app/hooks.ts';

export interface AuthGateProps {
  container: Container;
  children: ReactNode;
}

/**
 * Runs the silent refresh on boot and renders the children only when the session is open.
 * When the session ends later (refresh rejected), the user goes back to the login page with `next`.
 */
export function AuthGate({ container, children }: AuthGateProps) {
  const status = useAuth((s) => s.status);

  useEffect(() => {
    void container.authStore.getState().boot();
  }, [container]);

  useEffect(() => {
    if (status === 'anonymous') {
      const next = `${window.location.pathname}${window.location.search}`;
      window.location.assign(loginUrl(next));
    }
  }, [status]);

  if (status !== 'authenticated') {
    return (
      <main id="main" className="mx-auto w-full max-w-md p-6">
        <Skeleton lines={4} />
      </main>
    );
  }
  return <>{children}</>;
}
