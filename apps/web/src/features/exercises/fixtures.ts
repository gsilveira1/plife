import type { Exercise } from '@personallife/contracts';
import { TENANT_ID } from './test-utils.tsx';

export const EX_PLATFORM: Exercise = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71',
  tenantId: null,
  name: 'Supino reto',
  category: 'STRENGTH',
  level: 'BEGINNER',
  force: 'PUSH',
  mechanic: 'COMPOUND',
  equipment: 'BARBELL',
  primaryMuscles: ['CHEST'],
  secondaryMuscles: ['TRICEPS'],
  instructions: ['Deite no banco.', 'Desça a barra até o peito.'],
  mediaUrl: null,
  nameEn: 'Bench press',
  description: null,
  tips: [],
  tags: [],
  met: null,
  isUnilateral: false,
  bodyPart: 'CHEST',
  source: 'exercicios-bd-ptbr',
  sourceId: 'Bench_Press',
  active: true,
  updatedAt: '2026-10-17T12:00:00.000Z',
};

export const EX_TENANT: Exercise = {
  ...EX_PLATFORM,
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f72',
  tenantId: TENANT_ID,
  name: 'Agachamento na caixa',
  equipment: 'BODY_ONLY',
  bodyPart: null,
  primaryMuscles: ['QUADRICEPS'],
  secondaryMuscles: [],
  instructions: [],
  source: null,
  sourceId: null,
};
