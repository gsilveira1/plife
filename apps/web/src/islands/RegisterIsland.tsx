import { bootIsland } from '../app/boot.ts';
import { AppProviders } from '../app/AppProviders.tsx';
import { RegisterForm } from '../features/auth/RegisterForm.tsx';

export default function RegisterIsland() {
  const container = bootIsland({ surface: 'public' });
  return (
    <AppProviders container={container}>
      <RegisterForm container={container} />
    </AppProviders>
  );
}
