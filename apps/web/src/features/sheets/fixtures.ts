import type { ClientSummary, SheetSummary, SheetWithExercises } from '@personallife/contracts';
import { TRAINER_ID } from '../exercises/test-utils.tsx';

export const CLIENT_A = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f81';
export const CLIENT_B = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f82';
export const SHEET_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f91';
export const EX_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71';

export const clients: ClientSummary[] = [
  {
    id: CLIENT_A,
    name: 'Ana Souza',
    status: 'ACTIVE',
    modality: 'PRESENCIAL',
    trainerId: TRAINER_ID,
    hasPin: true,
    activeSheetId: null,
  } as ClientSummary,
  {
    id: CLIENT_B,
    name: 'Bia Lima',
    status: 'ACTIVE',
    modality: 'CONSULTORIA',
    trainerId: TRAINER_ID,
    hasPin: false,
    activeSheetId: null,
  } as ClientSummary,
];

export const draftSheet: SheetWithExercises = {
  id: SHEET_ID,
  clientId: CLIENT_A,
  trainerId: TRAINER_ID,
  name: 'Hipertrofia',
  goal: 'Ganho de massa',
  status: 'DRAFT',
  activatedAt: null,
  archivedAt: null,
  validUntil: '2026-12-31',
  copiedFromId: null,
  version: 1,
  createdAt: '2026-10-17T12:00:00.000Z',
  updatedAt: '2026-10-17T12:00:00.000Z',
  workouts: [
    {
      id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5fa1',
      name: 'Treino A',
      order: 0,
      items: [
        {
          id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5fb1',
          exerciseId: EX_ID,
          order: 0,
          sets: 3,
          reps: '10',
          load: '20kg',
          restSeconds: 60,
          notes: null,
        },
      ],
    },
  ],
  exercises: [
    {
      id: EX_ID,
      name: 'Supino reto',
      equipment: 'BARBELL',
      primaryMuscles: ['CHEST'],
      instructions: [],
      mediaUrl: null,
      media: [],
    },
  ],
};

export const summaries: SheetSummary[] = [
  { ...omitWorkouts(draftSheet), workoutCount: 1 },
  {
    ...omitWorkouts(draftSheet),
    id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f92',
    name: 'Força',
    status: 'ACTIVE',
    workoutCount: 2,
  },
  {
    ...omitWorkouts(draftSheet),
    id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f93',
    clientId: CLIENT_B,
    name: 'Consultoria',
    status: 'ARCHIVED',
    workoutCount: 3,
  },
];

function omitWorkouts(sheet: SheetWithExercises) {
  const { workouts: _w, exercises: _e, ...rest } = sheet;
  return rest;
}

/** Scripted GET: routes by path prefix. */
export function scriptedGet(overrides: Record<string, unknown> = {}) {
  return (path: string) => {
    for (const [prefix, value] of Object.entries(overrides))
      if (path.startsWith(prefix)) return Promise.resolve(value);
    if (path.startsWith('/v1/clients?'))
      return Promise.resolve({ items: clients, nextCursor: null });
    if (path.startsWith('/v1/sheets?'))
      return Promise.resolve({ items: summaries, nextCursor: null });
    if (path.startsWith(`/v1/clients/${CLIENT_A}/sheets`))
      return Promise.resolve({
        items: summaries.filter((s) => s.clientId === CLIENT_A),
        nextCursor: null,
      });
    if (path.startsWith(`/v1/sheets/${SHEET_ID}`)) return Promise.resolve(draftSheet);
    if (/^\/v1\/exercises\/[^/]+\/media$/.test(path))
      return Promise.resolve({ tenant: [], platform: [], visibleOwner: null });
    if (path.startsWith('/v1/exercises'))
      return Promise.resolve({
        items: [
          {
            id: EX_ID,
            tenantId: null,
            name: 'Supino reto',
            category: 'STRENGTH',
            level: null,
            force: null,
            mechanic: null,
            equipment: 'BARBELL',
            primaryMuscles: ['CHEST'],
            secondaryMuscles: [],
            instructions: [],
            mediaUrl: null,
            source: null,
            sourceId: null,
            active: true,
            updatedAt: '2026-10-17T12:00:00.000Z',
          },
        ],
        nextCursor: null,
      });
    return Promise.reject(new Error(`unexpected GET ${path}`));
  };
}
