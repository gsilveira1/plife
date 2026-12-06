/**
 * pt-BR dictionary. All text that the end user sees comes from these files (no hardcoded UI strings).
 * Keys use dot notation by area. Interpolation: `{name}`.
 *
 * `ptBR` is the full dictionary: it gives the `Dictionary` type, the texts of the Astro pages, and the
 * texts of the trainer and admin islands. The client page loads only `core` and `clientMessages`
 * (see `client.ts`), so that it does not download the texts of the trainer areas (finding A3).
 */
import { account } from './account.ts';
import { accountSettings } from './account-settings.ts';
import { adminConsole } from './admin-console.ts';
import { anamnesisClient, anamnesisTrainer } from './anamnesis.ts';
import { assessments } from './assessments.ts';
import { clients } from './clients.ts';
import { servicePlans } from './service-plans.ts';
import { core } from './core.ts';
import { exercisesSheets } from './exercises-sheets.ts';
import { exerciseMediaClient, exerciseMediaTrainer } from './exercise-media.ts';
import { notices } from './notices.ts';
import { platformPlans } from './platform-plans.ts';
import { trainingClient, trainingTrainer } from './training.ts';
import { whatsapp } from './whatsapp.ts';

export const ptBR = {
  ...clients,
  ...servicePlans,
  ...adminConsole,
  ...platformPlans,
  ...whatsapp,
  anamnesis: { ...anamnesisClient.anamnesis, ...anamnesisTrainer.anamnesis },
  ...assessments,
  ...exercisesSheets,
  training: { ...trainingClient.training, ...trainingTrainer.training },
  media: { ...exerciseMediaClient.media, ...exerciseMediaTrainer.media },
  ...core,
  ...account,
  ...accountSettings,
  ...notices,
} as const;

export type Dictionary = typeof ptBR;
