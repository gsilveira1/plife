import { bootIsland } from '../app/boot.ts';
import { ptBR } from '../i18n/pt-BR.ts';
import { createUserContainer } from '../services/userContainer.ts';
import { AppProviders } from '../app/AppProviders.tsx';
import { ResetPasswordForm } from '../features/auth/ResetPasswordForm.tsx';
import { RESET_TOKEN_KEY, forgetLinkToken, takeLinkToken } from '../features/auth/linkToken.ts';

/**
 * P2-S2: the reset link carries the token in the fragment (`#token=`). An old link with `?token=` still
 * works for one release. The token leaves the address bar before any request.
 */
const token = typeof window === 'undefined' ? null : takeLinkToken(RESET_TOKEN_KEY);

export default function ResetPasswordIsland() {
  const container = bootIsland({
    surface: 'public',
    messages: [ptBR],
    createContainer: createUserContainer,
  });
  return (
    <AppProviders container={container}>
      <ResetPasswordForm
        container={container}
        token={token}
        onTokenSpent={() => forgetLinkToken(RESET_TOKEN_KEY)}
      />
    </AppProviders>
  );
}
