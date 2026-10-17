import {
  Equipment,
  ExerciseCategory,
  ExerciseForce,
  ExerciseLevel,
  ExerciseMechanic,
  MuscleGroup,
} from './enums.js';
import type {
  Equipment as EquipmentType,
  ExerciseCategory as ExerciseCategoryType,
  ExerciseForce as ExerciseForceType,
  ExerciseLevel as ExerciseLevelType,
  ExerciseMechanic as ExerciseMechanicType,
  MuscleGroup as MuscleGroupType,
} from './enums.js';

/**
 * Mapping of the CC0 base `gugeldev/exercicios-bd-ptbr` (section 8.3) to the enums of contracts.
 * Additive (wave 2, admin-console): the seed and the admin import share this pure function.
 * The maps accept the pt-BR values of the full translation and the English values of the partial one.
 * Unmapped values are reported and mapped to `OTHER` (equipment) or `null`. A bad row never stops the import.
 */
export const EXERCISE_SOURCE = 'exercicios-bd-ptbr';

export interface RawExercise {
  id?: unknown;
  name?: unknown;
  force?: unknown;
  level?: unknown;
  mechanic?: unknown;
  equipment?: unknown;
  primaryMuscles?: unknown;
  secondaryMuscles?: unknown;
  instructions?: unknown;
  category?: unknown;
}

export interface MappedExercise {
  source: string;
  sourceId: string;
  name: string;
  category: ExerciseCategoryType | null;
  level: ExerciseLevelType | null;
  force: ExerciseForceType | null;
  mechanic: ExerciseMechanicType | null;
  equipment: EquipmentType | null;
  primaryMuscles: MuscleGroupType[];
  secondaryMuscles: MuscleGroupType[];
  instructions: string[];
}

export interface MappingResult {
  exercise: MappedExercise | null;
  /** Values without a mapping, as `field=value`. */
  unmapped: string[];
  /** Reason of a rejected row. */
  error?: string;
}

function normalize(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-');
}

const MUSCLES: Record<string, MuscleGroupType> = {
  abdominais: 'ABDOMINALS',
  abdominals: 'ABDOMINALS',
  abdutores: 'ABDUCTORS',
  abductors: 'ABDUCTORS',
  adutores: 'ADDUCTORS',
  adductors: 'ADDUCTORS',
  biceps: 'BICEPS',
  panturrilhas: 'CALVES',
  calves: 'CALVES',
  peito: 'CHEST',
  chest: 'CHEST',
  antebracos: 'FOREARMS',
  forearms: 'FOREARMS',
  gluteos: 'GLUTES',
  glutes: 'GLUTES',
  isquiotibiais: 'HAMSTRINGS',
  hamstrings: 'HAMSTRINGS',
  dorsais: 'LATS',
  lats: 'LATS',
  'inferior-das-costas': 'LOWER_BACK',
  'lower-back': 'LOWER_BACK',
  'meio-das-costas': 'MIDDLE_BACK',
  'middle-back': 'MIDDLE_BACK',
  pescoco: 'NECK',
  neck: 'NECK',
  quadriceps: 'QUADRICEPS',
  ombros: 'SHOULDERS',
  shoulders: 'SHOULDERS',
  trapezio: 'TRAPS',
  traps: 'TRAPS',
  triceps: 'TRICEPS',
};

const EQUIPMENT: Record<string, EquipmentType> = {
  'peso-do-corpo': 'BODY_ONLY',
  'body-only': 'BODY_ONLY',
  faixas: 'BANDS',
  bands: 'BANDS',
  barra: 'BARBELL',
  barbell: 'BARBELL',
  cabo: 'CABLE',
  cable: 'CABLE',
  halteres: 'DUMBBELL',
  dumbbell: 'DUMBBELL',
  'barra-w': 'E_Z_CURL_BAR',
  'e-z-curl-bar': 'E_Z_CURL_BAR',
  'bola-de-exercicio': 'EXERCISE_BALL',
  'exercise-ball': 'EXERCISE_BALL',
  'rolo-de-espuma': 'FOAM_ROLL',
  'foam-roll': 'FOAM_ROLL',
  kettlebell: 'KETTLEBELLS',
  kettlebells: 'KETTLEBELLS',
  maquina: 'MACHINE',
  machine: 'MACHINE',
  'bola-medicinal': 'MEDICINE_BALL',
  'medicine-ball': 'MEDICINE_BALL',
  outros: 'OTHER',
  other: 'OTHER',
};

const CATEGORY: Record<string, ExerciseCategoryType> = {
  forca: 'STRENGTH',
  strength: 'STRENGTH',
  alongamento: 'STRETCHING',
  stretching: 'STRETCHING',
  cardio: 'CARDIO',
  pliometria: 'PLYOMETRICS',
  plyometrics: 'PLYOMETRICS',
  powerlifting: 'POWERLIFTING',
  'levantamento-olimpico': 'OLYMPIC_WEIGHTLIFTING',
  'olympic-weightlifting': 'OLYMPIC_WEIGHTLIFTING',
  strongman: 'STRONGMAN',
};

const LEVEL: Record<string, ExerciseLevelType> = {
  iniciante: 'BEGINNER',
  beginner: 'BEGINNER',
  intermediario: 'INTERMEDIATE',
  intermediate: 'INTERMEDIATE',
  avancado: 'EXPERT',
  expert: 'EXPERT',
};

const FORCE: Record<string, ExerciseForceType> = {
  push: 'PUSH',
  empurrar: 'PUSH',
  pull: 'PULL',
  puxar: 'PULL',
  static: 'STATIC',
  estatico: 'STATIC',
};
const MECHANIC: Record<string, ExerciseMechanicType> = {
  composto: 'COMPOUND',
  compound: 'COMPOUND',
  isolado: 'ISOLATION',
  isolation: 'ISOLATION',
};

function mapOne<T extends string>(
  field: string,
  value: unknown,
  table: Record<string, T>,
  schema: { safeParse(v: unknown): { success: boolean } },
  unmapped: string[],
  fallback: T | null,
): T | null {
  const key = normalize(value);
  if (key === '') return null;
  const mapped = table[key];
  if (mapped) return mapped;
  const upper = key.toUpperCase().replace(/-/g, '_');
  if (schema.safeParse(upper).success) return upper as T;
  unmapped.push(`${field}=${String(value)}`);
  return fallback;
}

function mapMuscles(field: string, value: unknown, unmapped: string[]): MuscleGroupType[] {
  if (!Array.isArray(value)) return [];
  const out: MuscleGroupType[] = [];
  for (const item of value) {
    const mapped = mapOne(field, item, MUSCLES, MuscleGroup, unmapped, null);
    if (mapped && !out.includes(mapped)) out.push(mapped);
  }
  return out;
}

export function mapExercise(raw: RawExercise): MappingResult {
  const unmapped: string[] = [];
  const sourceId = typeof raw.id === 'string' ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (sourceId === '') return { exercise: null, unmapped, error: 'missing id' };
  if (name === '') return { exercise: null, unmapped, error: 'missing name' };
  const instructions = Array.isArray(raw.instructions)
    ? raw.instructions
        .filter((step): step is string => typeof step === 'string' && step.trim() !== '')
        .map((s) => s.trim())
    : [];
  return {
    exercise: {
      source: EXERCISE_SOURCE,
      sourceId,
      name,
      category: mapOne('category', raw.category, CATEGORY, ExerciseCategory, unmapped, null),
      level: mapOne('level', raw.level, LEVEL, ExerciseLevel, unmapped, null),
      force: mapOne('force', raw.force, FORCE, ExerciseForce, unmapped, null),
      mechanic: mapOne('mechanic', raw.mechanic, MECHANIC, ExerciseMechanic, unmapped, null),
      equipment: mapOne('equipment', raw.equipment, EQUIPMENT, Equipment, unmapped, 'OTHER'),
      primaryMuscles: mapMuscles('primaryMuscles', raw.primaryMuscles, unmapped),
      secondaryMuscles: mapMuscles('secondaryMuscles', raw.secondaryMuscles, unmapped),
      instructions,
    },
    unmapped,
  };
}
