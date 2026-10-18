/**
 * Texts of the client page (`/l/:token`) in addition to `core`: the workout and history tabs, the
 * client anamnesis form, the assessments tab, and the exercise media. Nothing of the trainer or admin
 * areas (finding A3).
 */
import type { Messages } from './index.ts';
import { anamnesisClient } from './anamnesis.ts';
import { assessments } from './assessments.ts';
import { exerciseMediaClient } from './exercise-media.ts';
import { trainingClient } from './training.ts';

export const clientMessages: readonly Messages[] = [
  trainingClient,
  anamnesisClient,
  assessments,
  exerciseMediaClient,
];
