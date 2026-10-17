// Helpers for the client link scenarios (section 7.4, "Página do cliente").
import http from 'k6/http';
import { check } from 'k6';

export function requireEnv(name) {
  const value = __ENV[name];
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

export function jsonHeaders(extra = {}) {
  return { headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...extra } };
}

/** POST /v1/link/unlock: returns the session token of the link or null. */
export function unlockLink(apiUrl, token, pin) {
  const res = http.post(`${apiUrl}/v1/link/unlock`, JSON.stringify({ token, pin }), {
    ...jsonHeaders(),
    tags: { name: 'link_unlock' },
  });
  const ok = check(res, { 'unlock 200': (r) => r.status === 200 });
  if (!ok) return null;
  return res.json('sessionToken');
}

export function authHeaders(sessionToken, extra = {}) {
  return jsonHeaders({ Authorization: `Bearer ${sessionToken}`, ...extra });
}

/** GET /v1/link/sheet: the active sheet and the workout of the day. */
export function getSheet(apiUrl, sessionToken) {
  const res = http.get(`${apiUrl}/v1/link/sheet`, {
    ...authHeaders(sessionToken),
    tags: { name: 'link_sheet' },
  });
  check(res, { 'sheet 200': (r) => r.status === 200 });
  return res;
}

/** POST /v1/link/sessions (idempotent through Idempotency-Key). */
export function startSession(apiUrl, sessionToken, workoutId, idempotencyKey) {
  const res = http.post(
    `${apiUrl}/v1/link/sessions`,
    JSON.stringify({ id: idempotencyKey, workoutId, startedAt: new Date().toISOString() }),
    {
      ...authHeaders(sessionToken, { 'Idempotency-Key': idempotencyKey }),
      tags: { name: 'link_session_start' },
    },
  );
  check(res, { 'session 200/201': (r) => r.status === 200 || r.status === 201 });
  return res;
}

/** POST /v1/link/sessions/:id/sets (idempotent through Idempotency-Key). */
export function logSet(apiUrl, sessionToken, sessionId, set, idempotencyKey) {
  const res = http.post(
    `${apiUrl}/v1/link/sessions/${sessionId}/sets`,
    JSON.stringify({ id: idempotencyKey, ...set }),
    {
      ...authHeaders(sessionToken, { 'Idempotency-Key': idempotencyKey }),
      tags: { name: 'link_set' },
    },
  );
  check(res, { 'set 200/201': (r) => r.status === 200 || r.status === 201 });
  return res;
}
