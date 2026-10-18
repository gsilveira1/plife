/** Throttle settings of the sensitive public routes. The limit comes from `THROTTLE_AUTH_LIMIT` (see `AppModule`). */
export const AUTH_THROTTLE_NAME = 'auth';
export const AUTH_THROTTLE = {
  name: 'default',
  limit: Number(process.env['THROTTLE_AUTH_LIMIT'] ?? '10'),
  ttl: 60_000,
};

/**
 * Patch 1 (section 15.7): the rate limit of the exercise media upload routes (upload, confirm, YouTube).
 * The limit comes from `THROTTLE_MEDIA_UPLOAD_LIMIT` (requests for each IP and minute).
 */
export const MEDIA_UPLOAD_THROTTLE = {
  name: 'default',
  limit: Number(process.env['THROTTLE_MEDIA_UPLOAD_LIMIT'] ?? '30'),
  ttl: 60_000,
};
