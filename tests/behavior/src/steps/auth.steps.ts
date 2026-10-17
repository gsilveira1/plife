import { Given } from '@cucumber/cucumber';
import type { ApiWorld } from '../support/world.js';

Given('que estou autenticado como treinador', async function (this: ApiWorld) {
  await this.loginAsTrainer();
});
