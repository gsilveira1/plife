import { Then } from '@cucumber/cucumber';
import type { ApiWorld } from '../support/world.js';

/** Shared assertions of the Problem Details body. Slices must not define these steps again. */
Then('o código do erro é {string}', function (this: ApiWorld, code: string) {
  const body = this.lastResponse?.body as { code?: string } | undefined;
  if (body?.code !== code)
    throw new Error(`expected error code ${code}, got ${JSON.stringify(body)}`);
});
