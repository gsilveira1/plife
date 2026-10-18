import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PersonalLifeDb } from '../../offline/db.ts';
import { pendingCount } from '../../offline/outbox.ts';
import {
  NetworkError,
  type HttpClient,
  type HttpMethod,
  type RequestOptions,
} from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import { createSyncStore } from '../../stores/syncStore.ts';
import { createWorkoutSessionStore } from '../../stores/workoutSessionStore.ts';
import {
  finishWorkout,
  flushNow,
  logSet,
  startWorkout,
  type WorkoutPorts,
} from './workoutActions.ts';

interface Call {
  method: HttpMethod;
  path: string;
  body: unknown;
  idempotencyKey: string | undefined;
}

let db: PersonalLifeDb;
let counter = 0;
let online = true;
let calls: Call[];
let ports: WorkoutPorts;
let owner: string | null;

beforeEach(async () => {
  counter += 1;
  db = new PersonalLifeDb(`actions-${counter}`);
  await db.open();
  online = true;
  calls = [];
  let seq = 0;
  const http = {
    request: async (method: HttpMethod, path: string, options: RequestOptions<unknown> = {}) => {
      if (!online) throw new NetworkError(new Error('offline'));
      calls.push({ method, path, body: options.body, idempotencyKey: options.idempotencyKey });
      return {};
    },
  } as unknown as HttpClient;
  ports = {
    http,
    workoutSessionStore: createWorkoutSessionStore(),
    syncStore: createSyncStore(),
    db: () => db,
    uuid: () => {
      seq += 1;
      return `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
    },
    now: () => 1_700_000_000_000 + seq,
  };
  owner = 'token-a';
  // The container binds the same link session to the workout store (follow-up 7).
  ports.workoutSessionStore.getState().bindOwner(owner);
  ports.syncStore.getState().bindOutbox({
    owner: () => owner,
    httpFor: () => http,
    telemetry: noopTelemetry(),
  });
});

describe('workout actions with the outbox (section 6.3)', () => {
  it('offline: start and sets wait in the outbox; online: the flush sends them in order, once', async () => {
    online = false;
    const sessionId = await startWorkout(ports, { sheetId: 'sheet-1', workoutId: 'w-a' });
    await logSet(ports, {
      sheetExerciseId: 'row1',
      exerciseId: 'ex1',
      setNumber: 1,
      reps: 10,
      load: 20,
    });
    await logSet(ports, {
      sheetExerciseId: 'row1',
      exerciseId: 'ex1',
      setNumber: 2,
      reps: 8,
      load: null,
    });
    await vi.waitFor(() => expect(ports.syncStore.getState().status).toBe('offline'));
    expect(await pendingCount(() => db, 'link')).toBe(3);
    expect(ports.syncStore.getState().pendingCount).toBe(3);
    expect(ports.workoutSessionStore.getState().sets).toHaveLength(2);
    expect(calls).toEqual([]);

    online = true;
    const result = await flushNow(ports);
    expect(result).toEqual({ status: 'done', sent: 3 });
    expect(calls.map((c) => [c.method, c.path])).toEqual([
      ['POST', '/v1/link/sessions'],
      ['POST', `/v1/link/sessions/${sessionId}/sets`],
      ['POST', `/v1/link/sessions/${sessionId}/sets`],
    ]);
    expect(calls[0]?.body).toMatchObject({
      id: sessionId,
      sheetId: 'sheet-1',
      workoutId: 'w-a',
      mode: 'SELF_GUIDED',
    });
    expect(calls[0]?.idempotencyKey).toBe(sessionId);
    const firstSet = (calls[1]?.body as { sets: { id: string; reps: number; loadKg: number }[] })
      .sets[0]!;
    expect(firstSet).toMatchObject({
      exerciseId: 'ex1',
      setNumber: 1,
      reps: 10,
      loadKg: 20,
      done: true,
    });
    expect(calls[1]?.idempotencyKey).toBe(firstSet.id);
    expect((calls[2]?.body as { sets: { loadKg?: number }[] }).sets[0]).not.toHaveProperty(
      'loadKg',
    );
    expect(await pendingCount(() => db, 'link')).toBe(0);
    expect(ports.syncStore.getState().pendingCount).toBe(0);

    // A second flush sends nothing: the ids were sent once.
    expect(await flushNow(ports)).toEqual({ status: 'idle', sent: 0 });
    expect(calls).toHaveLength(3);
  });

  it('finish enqueues the PATCH after the sets and clears the local session', async () => {
    const sessionId = await startWorkout(ports, { sheetId: 'sheet-1', workoutId: 'w-a' });
    await logSet(ports, {
      sheetExerciseId: 'row1',
      exerciseId: 'ex1',
      setNumber: 1,
      reps: 10,
      load: 20,
    });
    await finishWorkout(ports, 7);
    expect(ports.workoutSessionStore.getState().sessionId).toBeNull();
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2]).toMatchObject({
      method: 'PATCH',
      path: `/v1/link/sessions/${sessionId}`,
      idempotencyKey: `${sessionId}:finish`,
    });
    expect(calls[2]?.body).toMatchObject({ perceivedEffort: 7 });
    expect(await pendingCount(() => db, 'link')).toBe(0);
  });

  it('binds each entry to the current link session (A2)', async () => {
    online = false;
    await startWorkout(ports, { sheetId: 'sheet-1', workoutId: 'w-a' });
    const entries = await db.outbox.toArray();
    expect(entries.map((e) => e.owner)).toEqual(['token-a']);
    expect(await pendingCount(() => db, 'link', 'token-a')).toBe(1);
    expect(await pendingCount(() => db, 'link', 'token-b')).toBe(0);
  });

  it('refuses a write when no link session owns the outbox', async () => {
    owner = null;
    await expect(startWorkout(ports, { sheetId: 'sheet-1', workoutId: 'w-a' })).rejects.toThrow(
      /link session/,
    );
    expect(await db.outbox.count()).toBe(0);
  });

  it('refuses a set without a session in progress', async () => {
    await expect(
      logSet(ports, {
        sheetExerciseId: 'row1',
        exerciseId: 'ex1',
        setNumber: 1,
        reps: 10,
        load: 20,
      }),
    ).rejects.toThrow('No workout session in progress');
  });
});
