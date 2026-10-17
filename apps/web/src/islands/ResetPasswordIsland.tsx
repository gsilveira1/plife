import { bootIsland } from '../app/boot.ts';
import { ptBR } from '../i18n/pt-BR.ts';
import { createUserContainer } from '../services/userContainer.ts';
import { AppProviders } from '../app/AppProviders.tsx';
import { ResetPasswordForm } from '../features/auth/ResetPasswordForm.tsx';

export default function ResetPasswordIsland() {
  const container = bootIsland({
    surface: 'public',
    messages: [ptBR],
    createContainer: createUserContainer,
  });
  const token = new URLSearchParams(window.location.search).get('token');
  return (
    <AppProviders container={container}>
      <ResetPasswordForm container={container} token={token} />
    </AppProviders>
  );
}
