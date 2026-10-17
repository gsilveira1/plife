import { BeforeAll, setDefaultTimeout } from '@cucumber/cucumber';
import { apiUrl } from './world.js';

setDefaultTimeout(30_000);

BeforeAll(async function () {
  const base = apiUrl();
  let response: Response;
  try {
    response = await fetch(`${base}/health/live`);
  } catch (error) {
    throw new Error(`the API at ${base} is not reachable: ${(error as Error).message}`);
  }
  if (!response.ok) {
    throw new Error(`the API at ${base} answered ${response.status} on /health/live`);
  }
});
