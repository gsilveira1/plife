import { bootIsland } from '../app/boot.ts';
import { AppProviders } from '../app/AppProviders.tsx';
import { ClientFlow } from '../features/link/ClientFlow.tsx';
import { tokenFromPath } from '../features/link/manifest.ts';

/** Client page (`/l/:token`): the surface that works offline (section 6.1). */
export default function ClientApp() {
  const container = bootIsland({ surface: 'client', outboxScope: 'link' });
  const token = tokenFromPath(window.location.pathname);
  return (
    <AppProviders container={container}>
      <ClientFlow container={container} token={token} />
    </AppProviders>
  );
}
