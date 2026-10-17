import { Then, When } from '@cucumber/cucumber';
import type { ApiWorld } from '../support/world.js';

When('eu chamo GET {string} sem autenticação', async function (this: ApiWorld, path: string) {
  await this.request('GET', path, undefined, { auth: false });
});

When('eu chamo GET {string}', async function (this: ApiWorld, path: string) {
  await this.request('GET', path);
});

Then('a resposta tem o status {int}', function (this: ApiWorld, status: number) {
  this.expectStatus(status);
});
