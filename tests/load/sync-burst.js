// Sync burst: the gym Wi-Fi comes back and many PWAs flush their outbox at the same time.
// Each outbox has several sets with client-generated UUIDs. The same batch is sent twice
// to prove that the Idempotency-Key makes the replay harmless (no duplicate sets).
import { check } from 'k6';
import { requireEnv, unlockLink, getSheet, startSession, logSet } from './lib/link.js';

const API_URL = requireEnv('API_URL');
const LINK_TOKEN = requireEnv('LINK_TOKEN');
const LINK_PIN = requireEnv('LINK_PIN');
const SETS_PER_OUTBOX = 8;

export const options = {
  scenarios: {
    sync_burst: {
      executor: 'constant-arrival-rate',
      rate: 30,
      timeUnit: '1s',
      duration: '2m',
      preAllocatedVUs: 50,
      maxVUs: 300,
    },
  },
  thresholds: {
    'http_req_duration{name:link_set}': ['p(95)<400'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    'checks{check:replay is idempotent}': ['rate>0.999'],
  },
};

export default function () {
  const sessionToken = unlockLink(API_URL, LINK_TOKEN, LINK_PIN);
  if (!sessionToken) return;
  const sheet = getSheet(API_URL, sessionToken);
  const workoutId = sheet.json('nextWorkout.id') || sheet.json('workouts.0.id');
  if (!workoutId) return;

  const sessionKey = crypto.randomUUID();
  const started = startSession(API_URL, sessionToken, workoutId, sessionKey);
  if (started.status !== 200 && started.status !== 201) return;
  const trainingSessionId = started.json('id') || sessionKey;

  const outbox = [];
  for (let i = 1; i <= SETS_PER_OUTBOX; i += 1) {
    outbox.push({
      key: crypto.randomUUID(),
      set: {
        exerciseId: null,
        setNumber: i,
        reps: 12,
        weightKg: 15,
        loggedAt: new Date().toISOString(),
      },
    });
  }

  const firstIds = outbox.map((item) =>
    logSet(API_URL, sessionToken, trainingSessionId, item.set, item.key).json('id'),
  );
  // The PWA lost the responses and sends the same outbox again.
  const replayIds = outbox.map((item) =>
    logSet(API_URL, sessionToken, trainingSessionId, item.set, item.key).json('id'),
  );

  check(replayIds, {
    'replay is idempotent': (ids) => ids.every((id, index) => id === firstIds[index]),
  });
}
