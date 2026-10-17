import { Before } from '@cucumber/cucumber';
import { listActiveClients, setStatus } from './clients.js';
import type { ApiWorld } from './world.js';

/**
 * The BDD trainer is on the FREE plan (five active clients, RN36). The clients of previous scenarios
 * and runs stay in the database, so each `@clientes` scenario starts with every client inactive.
 */
Before({ tags: '@clientes' }, async function (this: ApiWorld) {
  await this.loginAsTrainer();
  for (const client of await listActiveClients(this)) {
    await setStatus(this, client, 'INACTIVE');
    this.expectStatus(200);
  }
});
