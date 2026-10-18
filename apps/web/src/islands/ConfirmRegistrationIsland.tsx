import { bootIsland } from '../app/boot.ts';
import { ptBR } from '../i18n/pt-BR.ts';
import { createUserContainer } from '../services/userContainer.ts';
import { AppProviders } from '../app/AppProviders.tsx';
import { ConfirmRegistration } from '../features/auth/ConfirmRegistration.tsx';

/** Reads the token of the link one time, then removes it from the address bar and the history. */
function takeToken(): string | null {
  const url = new URL(window.location.href);
  const token = url.searchParams.get('token');
  if (token) {
    url.searchParams.delete('token');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`);
  }
  return token;
}

const token = typeof window === 'undefined' ? null : takeToken();

export default function ConfirmRegistrationIsland() {
  const container = bootIsland({
    surface: 'public',
    messages: [ptBR],
    createContainer: createUserContainer,
  });
  return (
    <AppProviders container={container}>
      <ConfirmRegistration
        container={container}
        token={token}
        onSuccess={() => window.location.assign('/app')}
      />
    </AppProviders>
  );
}
