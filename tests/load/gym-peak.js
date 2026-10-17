// Gym peak (18 h to 20 h): clients open their link, read the sheet and log sets in bursts.
// Runs every night against staging (nightly.yml) and before a release.
//
// Needs a seeded client link: LINK_TOKEN and LINK_PIN. Every VU shares the same link in
// this first version; wave 2 adds a CSV of links (SharedArray) so that the lock after
// 5 wrong PINs and the per-client idempotency are exercised for many clients.
import { sleep } from 'k6';
import { requireEnv, unlockLink, getSheet, startSession, logSet } from './lib/link.js';

const API_URL = requireEnv('API_URL');
const LINK_TOKEN = requireEnv('LINK_TOKEN');
const LINK_PIN = requireEnv('LINK_PIN');

export const options = {
  scenarios: {
    // Clients arrive at the gym: unlocks ramp from 0 to 30 per second.
    unlock_ramp: {
      executor: 'ramping-arrival-rate',
      exec: 'unlock',
      startRate: 1,
      timeUnit: '1s',
      preAllocatedVUs: 20,
      maxVUs: 100,
      stages: [
        { target: 10, duration: '1m' },
        { target: 30, duration: '2m' },
        { target: 5, duration: '1m' },
      ],
      tags: { scenario: 'unlock_ramp' },
    },
    // Clients read the sheet while they train.
    sheet_reads: {
      executor: 'constant-arrival-rate',
      exec: 'readSheet',
      rate: 50,
      timeUnit: '1s',
      duration: '4m',
      preAllocatedVUs: 30,
      maxVUs: 150,
      tags: { scenario: 'sheet_reads' },
    },
    // Bursts of sets at the end of each exercise.
    set_bursts: {
      executor: 'ramping-arrival-rate',
      exec: 'logSets',
      startRate: 5,
      timeUnit: '1s',
      preAllocatedVUs: 30,
      maxVUs: 200,
      stages: [
        { target: 40, duration: '30s' },
        { target: 5, duration: '30s' },
        { target: 80, duration: '30s' },
        { target: 5, duration: '30s' },
        { target: 120, duration: '30s' },
        { target: 0, duration: '30s' },
      ],
      tags: { scenario: 'set_bursts' },
    },
  },
  thresholds: {
    'http_req_duration{name:link_unlock}': ['p(95)<500'],
    'http_req_duration{name:link_sheet}': ['p(95)<300'],
    'http_req_duration{name:link_set}': ['p(95)<300'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

// One unlock for each VU, reused by the read and set scenarios.
let sessionToken = null;
let workoutId = null;
let trainingSessionId = null;

function ensureSession() {
  if (!sessionToken) {
    sessionToken = unlockLink(API_URL, LINK_TOKEN, LINK_PIN);
    if (!sessionToken) return false;
    const sheet = getSheet(API_URL, sessionToken);
    if (sheet.status === 200) {
      workoutId = sheet.json('nextWorkout.id') || sheet.json('workouts.0.id') || null;
    }
  }
  return sessionToken !== null;
}

export function unlock() {
  unlockLink(API_URL, LINK_TOKEN, LINK_PIN);
  sleep(0.5);
}

export function readSheet() {
  if (!ensureSession()) return;
  getSheet(API_URL, sessionToken);
}

export function logSets() {
  if (!ensureSession() || !workoutId) return;
  if (!trainingSessionId) {
    const key = crypto.randomUUID();
    const started = startSession(API_URL, sessionToken, workoutId, key);
    if (started.status !== 200 && started.status !== 201) return;
    trainingSessionId = started.json('id') || key;
  }
  const set = {
    exerciseId: null,
    setNumber: 1,
    reps: 10,
    weightKg: 20,
    loggedAt: new Date().toISOString(),
  };
  logSet(API_URL, sessionToken, trainingSessionId, set, crypto.randomUUID());
}
