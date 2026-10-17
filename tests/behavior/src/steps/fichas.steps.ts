// Steps of features/fichas. They return 'pending' until wave 2 delivers the sheets module.
// Remove the @wip tag of the feature and implement these steps with the contracts of
// @personallife/contracts (CreateSheetRequest, POST /v1/sheets/:id/activate, GET /v1/clients/:id/sheets).
import { Given, Then, When } from '@cucumber/cucumber';
import type { ApiWorld } from '../support/world.js';

Given(
  'que o cliente {string} tem a ficha {string} ativa',
  function (this: ApiWorld, _client: string, _sheet: string) {
    return 'pending';
  },
);

When(
  'o treinador ativa a ficha {string} para {string}',
  function (this: ApiWorld, _sheet: string, _client: string) {
    return 'pending';
  },
);

Then('a ficha {string} fica ativa', function (this: ApiWorld, _sheet: string) {
  return 'pending';
});

Then('a ficha {string} fica arquivada no histórico', function (this: ApiWorld, _sheet: string) {
  return 'pending';
});
