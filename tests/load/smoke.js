// Smoke load test: health and login under a small constant load.
// Runs on every merge to main against staging (section 11.1).
import http from 'k6/http';
import { check, sleep } from 'k6';
import { requireEnv, jsonHeaders } from './lib/link.js';

const API_URL = requireEnv('API_URL');
const LOGIN_EMAIL = __ENV.LOGIN_EMAIL;
const LOGIN_PASSWORD = __ENV.LOGIN_PASSWORD;

export const options = {
  scenarios: {
    smoke: { executor: 'constant-vus', vus: 5, duration: __ENV.SMOKE_DURATION || '1m' },
  },
  thresholds: {
    http_req_duration: ['p(95)<300'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const live = http.get(`${API_URL}/health/live`, { tags: { name: 'health_live' } });
  check(live, { 'health/live 200': (r) => r.status === 200 });

  if (LOGIN_EMAIL && LOGIN_PASSWORD) {
    const login = http.post(
      `${API_URL}/v1/auth/login`,
      JSON.stringify({ email: LOGIN_EMAIL, password: LOGIN_PASSWORD }),
      { ...jsonHeaders(), tags: { name: 'auth_login' } },
    );
    check(login, {
      'login 200': (r) => r.status === 200,
      'login returns a token or asks MFA': (r) =>
        r.status === 200 && (r.json('accessToken') !== undefined || r.json('mfaRequired') === true),
    });
  }
  sleep(1);
}
