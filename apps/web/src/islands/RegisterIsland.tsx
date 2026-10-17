import { bootIsland } from '../app/boot.ts';
import { ptBR } from '../i18n/pt-BR.ts';
import { createUserContainer } from '../services/userContainer.ts';
import { AppProviders } from '../app/AppProviders.tsx';
import { RegisterForm } from '../features/auth/RegisterForm.tsx';

export default function RegisterIsland() {
  const container = bootIsland({
    surface: 'public',
    messages: [ptBR],
    createContainer: createUserContainer,
  });
  return (
    <AppProviders container={container}>
      <RegisterForm container={container} />
    </AppProviders>
  );
}
