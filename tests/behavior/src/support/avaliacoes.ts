import type {
  Assessment,
  CreateClientRequest,
  CreateSkinfoldAssessmentRequest,
  Entitlement,
  Sex,
} from '@personallife/contracts';
import type { ApiWorld } from './world.js';

/** Reference case of section 8.1: 34 years, 52 kg, folds 5/7/3/5/10/3/11 (S = 44 mm). */
export const REFERENCE_FOLDS = {
  chest: 5,
  triceps: 7,
  midaxillary: 3,
  subscapular: 5,
  thigh: 10,
  suprailiac: 3,
  abdominal: 11,
};

export interface AvaliacoesState {
  clientId?: string;
  assessment?: Assessment;
  linkToken?: string;
  linkSession?: string;
}

const states = new WeakMap<ApiWorld, AvaliacoesState>();

/** Scenario state of the assessments steps, kept outside the World so that `world.ts` stays as it is. */
export function stateOf(world: ApiWorld): AvaliacoesState {
  let state = states.get(world);
  if (!state) {
    state = {};
    states.set(world, state);
  }
  return state;
}

export function requireClientId(world: ApiWorld): string {
  const id = stateOf(world).clientId;
  if (!id) throw new Error('no client was created in this scenario');
  return id;
}

export async function createClient(world: ApiWorld, name: string, sex: Sex): Promise<string> {
  const body: CreateClientRequest = { name, sex, modality: 'PRESENCIAL' };
  const response = await world.request('POST', '/v1/clients', body);
  if (response.status !== 201) {
    throw new Error(
      `client create failed with status ${response.status}: ${JSON.stringify(response.body)}`,
    );
  }
  const id = (response.body as { id: string }).id;
  stateOf(world).clientId = id;
  return id;
}

export async function setEntitlement(
  world: ApiWorld,
  clientId: string,
  feature: Entitlement,
  enabled: boolean,
): Promise<void> {
  const response = await world.request('PUT', `/v1/clients/${clientId}/entitlements`, {
    entitlements: { [feature]: enabled },
  });
  if (response.status !== 200 && response.status !== 204) {
    throw new Error(
      `entitlement update failed with status ${response.status}: ${JSON.stringify(response.body)}`,
    );
  }
}

export function skinfoldBody(
  ageYears: number,
  weightKg: number,
  folds: number[],
): CreateSkinfoldAssessmentRequest {
  const [chest, triceps, midaxillary, subscapular, thigh, suprailiac, abdominal] = folds;
  return {
    performedAt: new Date().toISOString(),
    ageYears,
    heightCm: 170,
    weightKg,
    folds: {
      chest: chest!,
      triceps: triceps!,
      midaxillary: midaxillary!,
      subscapular: subscapular!,
      thigh: thigh!,
      suprailiac: suprailiac!,
      abdominal: abdominal!,
    },
    girths: {},
  };
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
