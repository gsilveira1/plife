import { test as setup } from '@playwright/test';

/**
 * Placeholder of the authentication setup. Wave 2 fills it: log in as the seeded trainer
 * through the real login page and save the storage state to `test-results/.auth/trainer.json`.
 * The smoke tests do not need a session.
 */
setup('trainer session placeholder', async () => {
  setup.info().annotations.push({
    type: 'todo',
    description: 'Log in through /login and save the storage state when the trainer pages exist.',
  });
});
