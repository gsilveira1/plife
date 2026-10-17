/** Throttle settings of the sensitive public routes. The limit comes from `THROTTLE_AUTH_LIMIT` (see `AppModule`). */
export const AUTH_THROTTLE_NAME = 'auth';
export const AUTH_THROTTLE = {
  name: 'default',
  limit: Number(process.env['THROTTLE_AUTH_LIMIT'] ?? '10'),
  ttl: 60_000,
};
