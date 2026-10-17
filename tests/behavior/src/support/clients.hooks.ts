import { Before } from '@cucumber/cucumber';
import { listActiveClients, setStatus } from './clients.js';
import type { ApiWorld } from './world.js';

/**
 * The BDD trainer is on the FREE plan (five active clients, RN36). The clients of previous scenarios
 * and runs stay in the database, and the steps of all slices create clients for the same trainer.
 * Thus, each scenario starts with every client of the trainer inactive.
 * The hook then removes the token and the response, so the scenario starts without a session.
 */
Before(async function (this: ApiWorld) {
  await this.loginAsTrainer();
  for (const client of await listActiveClients(this)) {
    await setStatus(this, client, 'INACTIVE');
    this.expectStatus(200);
  }
  this.accessToken = undefined;
  this.lastResponse = undefined;
});
