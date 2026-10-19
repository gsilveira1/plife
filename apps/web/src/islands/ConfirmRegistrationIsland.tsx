import { bootIsland } from '../app/boot.ts';
import { ptBR } from '../i18n/pt-BR.ts';
import { createUserContainer } from '../services/userContainer.ts';
import { AppProviders } from '../app/AppProviders.tsx';
import { ConfirmRegistration } from '../features/auth/ConfirmRegistration.tsx';
import { CONFIRM_TOKEN_KEY, forgetLinkToken, takeLinkToken } from '../features/auth/linkToken.ts';

/**
 * P2-S2: the token leaves the address bar when the module loads, before the boot sends any request or any
 * telemetry. It stays in the tab (`sessionStorage`) until the page ends its work, so a reload still works.
 */
const token = typeof window === 'undefined' ? null : takeLinkToken(CONFIRM_TOKEN_KEY);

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
        onTokenSpent={() => forgetLinkToken(CONFIRM_TOKEN_KEY)}
      />
    </AppProviders>
  );
}
