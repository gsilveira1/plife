import { RouterProvider } from '@tanstack/react-router';
import { useMemo } from 'react';
import { bootIsland } from '../app/boot.ts';
import { ptBR } from '../i18n/pt-BR.ts';
import { createUserContainer } from '../services/userContainer.ts';
import { AppProviders } from '../app/AppProviders.tsx';
import { AuthGate } from '../features/shell/AuthGate.tsx';
import { createTrainerRouter } from '../routes/trainer.tsx';

/** Trainer area (`/app/*`): one React island with its own router and bundle. */
export default function TrainerApp() {
  const container = bootIsland({
    surface: 'trainer',
    outboxScope: 'user',
    messages: [ptBR],
    createContainer: createUserContainer,
  });
  const router = useMemo(() => createTrainerRouter(container), [container]);
  return (
    <AppProviders container={container}>
      <AuthGate container={container}>
        <RouterProvider router={router} />
      </AuthGate>
    </AppProviders>
  );
}
