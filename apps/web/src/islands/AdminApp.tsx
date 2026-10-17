import { RouterProvider } from '@tanstack/react-router';
import { useMemo } from 'react';
import { bootIsland } from '../app/boot.ts';
import { ptBR } from '../i18n/pt-BR.ts';
import { createUserContainer } from '../services/userContainer.ts';
import { AppProviders } from '../app/AppProviders.tsx';
import { AuthGate } from '../features/shell/AuthGate.tsx';
import { createAdminRouter } from '../routes/admin.tsx';

/** Admin console (`/admin/*`): one React island with its own router and bundle. */
export default function AdminApp() {
  const container = bootIsland({
    surface: 'admin',
    messages: [ptBR],
    createContainer: createUserContainer,
  });
  const router = useMemo(() => createAdminRouter(container), [container]);
  return (
    <AppProviders container={container}>
      <AuthGate container={container}>
        <RouterProvider router={router} />
      </AuthGate>
    </AppProviders>
  );
}
