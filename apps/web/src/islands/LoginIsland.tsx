import { bootIsland } from '../app/boot.ts';
import { ptBR } from '../i18n/pt-BR.ts';
import { createUserContainer } from '../services/userContainer.ts';
import { AppProviders } from '../app/AppProviders.tsx';
import { LoginForm } from '../features/auth/LoginForm.tsx';
import { t } from '../i18n/index.ts';
import { safeNext } from '../routes/guards.ts';

export default function LoginIsland() {
  const container = bootIsland({
    surface: 'public',
    messages: [ptBR],
    createContainer: createUserContainer,
  });
  const params = new URLSearchParams(window.location.search);
  const next = safeNext(params.get('next'), '/app');
  const notice =
    params.get('reason') === 'logout'
      ? t('auth.loggedOut')
      : params.get('reason') === 'expired'
        ? t('common.sessionExpired')
        : undefined;

  return (
    <AppProviders container={container}>
      <LoginForm
        container={container}
        notice={notice}
        onSuccess={() => {
          const auth = container.authStore.getState();
          const target =
            next === '/app' && auth.isPlatformMember() && auth.user?.tenantId === null
              ? '/admin'
              : next;
          window.location.assign(target);
        }}
      />
    </AppProviders>
  );
}
