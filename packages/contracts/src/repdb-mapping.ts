import { z } from 'zod';
import {
  BodyPart,
  Equipment,
  ExerciseCategory,
  ExerciseForce,
  ExerciseLevel,
  ExerciseMechanic,
  MuscleGroup,
} from './enums.js';
import type {
  BodyPart as BodyPartType,
  Equipment as EquipmentType,
  ExerciseCategory as ExerciseCategoryType,
  ExerciseForce as ExerciseForceType,
  ExerciseLevel as ExerciseLevelType,
  ExerciseMechanic as ExerciseMechanicType,
  MuscleGroup as MuscleGroupType,
} from './enums.js';
import { REPDB_SOURCE } from './exercise-media.js';
import { ExerciseTag } from './exercises.js';

/**
 * Mapping of the RepDB free tier (architecture v1.3, sections 8.3 and 15.2.1) to the enums of contracts.
 * Additive (patch 1, `feature/repdb-library`): the seed and the admin import share these pure functions.
 * A bad row never stops the import: the function returns a rejected result or reports the unmapped values.
 * `exercise-mapping.ts` (the previous CC0 base) stays as it is, because a removal is not additive.
 */

/** The pinned commit of `RepDB/exercise-dataset` (section 15.2.1). Change it only with a new license check. */
export const REPDB_COMMIT = 'd86f9612bee19db1069557bcac5c957021057eb9';

/** The base URL of the files of the pinned commit. */
export const REPDB_BASE_URL = `https://raw.githubusercontent.com/RepDB/exercise-dataset/${REPDB_COMMIT}`;

/** The data file of the pinned commit. */
export const REPDB_EXERCISES_URL = `${REPDB_BASE_URL}/exercises.json`;

/** The license file of the pinned commit (section 15.2.1, step 1). */
export const REPDB_LICENSE_FILE = 'LICENSE-DATA.md';

/** A RepDB row as it is in `exercises.json`. Each field is `unknown`, because the file is external data. */
export interface RawRepdbExercise {
  id?: unknown;
  name_en?: unknown;
  description_en?: unknown;
  category?: unknown;
  force_type?: unknown;
  mechanic?: unknown;
  difficulty?: unknown;
  /** Absent = body weight. */
  equipment?: unknown;
  body_part?: unknown;
  primary_muscles?: unknown;
  secondary_muscles?: unknown;
  goals?: unknown;
  tags?: unknown;
  is_unilateral?: unknown;
  is_bodyweight?: unknown;
  instructions_en?: unknown;
  tips_en?: unknown;
  met?: unknown;
  images?: unknown;
  variation_group?: unknown;
}

/** The pt-BR text of one exercise (machine translation, reviewed later in the admin console). */
export const RepdbTranslation = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().optional(),
  instructions: z.array(z.string()).default([]),
  tips: z.array(z.string()).default([]),
});
export type RepdbTranslation = z.infer<typeof RepdbTranslation>;

/** The pt-BR overlay file (`prisma/seeds/data/repdb-ptbr.json`), keyed by the RepDB id. */
export const RepdbTranslationFile = z.object({
  source: z.literal(REPDB_SOURCE),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  language: z.literal('pt-BR'),
  note: z.string().optional(),
  exercises: z.record(z.string(), RepdbTranslation),
});
export type RepdbTranslationFile = z.infer<typeof RepdbTranslationFile>;

export interface MappedRepdbExercise {
  source: typeof REPDB_SOURCE;
  sourceId: string;
  /** The pt-BR name, or the English name when the row has no translation. */
  name: string;
  nameEn: string;
  /** The pt-BR description, else the English description, else null. */
  description: string | null;
  category: ExerciseCategoryType | null;
  level: ExerciseLevelType | null;
  force: ExerciseForceType | null;
  mechanic: ExerciseMechanicType | null;
  equipment: EquipmentType;
  primaryMuscles: MuscleGroupType[];
  /** The groups that are also in `primaryMuscles` are removed. */
  secondaryMuscles: MuscleGroupType[];
  instructions: string[];
  tips: string[];
  tags: string[];
  met: number | null;
  isUnilateral: boolean;
  /** Additive (patch 2, section 8.3): null when the row has no body part or an unknown value. */
  bodyPart: BodyPartType | null;
}

export interface RepdbMappingResult {
  exercise: MappedRepdbExercise | null;
  /** Values without a mapping, as `field=value`. `translation=missing` when the row has no pt-BR text. */
  unmapped: string[];
  /** True when the row has no pt-BR translation and keeps the English text. */
  untranslated: boolean;
  /** The reason of a rejected row. */
  error?: string;
}

/** The maximum number of tags of one exercise (the same limit as `SaveExerciseRequest`). */
const MAX_TAGS = 20;
/** `exercises.met` is `Decimal(5, 2)`. */
const MAX_MET = 999.99;

function key(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

const CATEGORY: Record<string, ExerciseCategoryType> = {
  strength: 'STRENGTH',
  stretching: 'STRETCHING',
  cardio: 'CARDIO',
  plyometrics: 'PLYOMETRICS',
  powerlifting: 'POWERLIFTING',
  olympic: 'OLYMPIC_WEIGHTLIFTING',
  strongman: 'STRONGMAN',
};

const LEVEL: Record<string, ExerciseLevelType> = {
  beginner: 'BEGINNER',
  intermediate: 'INTERMEDIATE',
  advanced: 'EXPERT',
  expert: 'EXPERT',
};

const FORCE: Record<string, ExerciseForceType> = {
  push: 'PUSH',
  pull: 'PULL',
  static: 'STATIC',
  dynamic: 'DYNAMIC',
};

const MECHANIC: Record<string, ExerciseMechanicType> = {
  compound: 'COMPOUND',
  isolation: 'ISOLATION',
};

/** Patch 2 (section 8.3): the nine `body_part` values of the pinned commit. */
const BODY_PART: Record<string, BodyPartType> = {
  core: 'CORE',
  full_body: 'FULL_BODY',
  back: 'BACK',
  chest: 'CHEST',
  shoulders: 'SHOULDERS',
  upper_arms: 'UPPER_ARMS',
  lower_arms: 'LOWER_ARMS',
  upper_legs: 'UPPER_LEGS',
  lower_legs: 'LOWER_LEGS',
};

/**
 * The RepDB equipment values of the pinned commit. The equipment enum has a short list for the filters,
 * so most of the specific items go to MACHINE or OTHER. A value that is not in this table is reported.
 */
const EQUIPMENT: Record<string, EquipmentType> = {
  barbell: 'BARBELL',
  trap_bar: 'BARBELL',
  dumbbell: 'DUMBBELL',
  ez_bar: 'E_Z_CURL_BAR',
  cable: 'CABLE',
  kettlebell: 'KETTLEBELLS',
  loop_band: 'BANDS',
  resistance_band: 'BANDS',
  stability_ball: 'EXERCISE_BALL',
  slam_ball: 'MEDICINE_BALL',
  medicine_ball: 'MEDICINE_BALL',
  foam_roller: 'FOAM_ROLL',
  // Machines with a weight stack or plates, and the cardio machines.
  ab_crunch_machine: 'MACHINE',
  air_bike: 'MACHINE',
  assisted_pullup_machine: 'MACHINE',
  back_extension_machine: 'MACHINE',
  bicep_curl_machine: 'MACHINE',
  chest_fly_machine: 'MACHINE',
  chest_press_machine: 'MACHINE',
  dip_machine: 'MACHINE',
  donkey_calf_raise_machine: 'MACHINE',
  elliptical: 'MACHINE',
  glute_ham_developer: 'MACHINE',
  hack_squat: 'MACHINE',
  hip_abduction_machine: 'MACHINE',
  hip_adduction_machine: 'MACHINE',
  hip_thrust_machine: 'MACHINE',
  lat_pulldown_machine: 'MACHINE',
  leg_curl: 'MACHINE',
  leg_extension: 'MACHINE',
  leg_press: 'MACHINE',
  pec_deck: 'MACHINE',
  plate_loaded_dip_machine: 'MACHINE',
  plate_loaded_lateral_raise_machine: 'MACHINE',
  preacher_curl_machine: 'MACHINE',
  reverse_fly_machine: 'MACHINE',
  rower: 'MACHINE',
  seated_calf_raise_machine: 'MACHINE',
  seated_row_machine: 'MACHINE',
  shoulder_press_machine: 'MACHINE',
  shrug_machine: 'MACHINE',
  ski_erg: 'MACHINE',
  smith_machine: 'MACHINE',
  stair_climber: 'MACHINE',
  standing_calf_raise_machine: 'MACHINE',
  stationary_bike: 'MACHINE',
  treadmill: 'MACHINE',
  tricep_extension_machine: 'MACHINE',
  // Other gym equipment without a value in the enum.
  ab_wheel: 'OTHER',
  battle_rope: 'OTHER',
  climbing_rope: 'OTHER',
  dip_station: 'OTHER',
  flat_bench: 'OTHER',
  jump_rope: 'OTHER',
  plates: 'OTHER',
  plyo_box: 'OTHER',
  pull_up_bar: 'OTHER',
  rings: 'OTHER',
  sled: 'OTHER',
  suspension_trainer: 'OTHER',
  wrist_roller: 'OTHER',
};

/** The anatomical muscles of RepDB to the muscle groups of the filters. */
const MUSCLES: Record<string, MuscleGroupType> = {
  rectus_abdominis: 'ABDOMINALS',
  transverse_abdominis: 'ABDOMINALS',
  obliques: 'ABDOMINALS',
  abductors: 'ABDUCTORS',
  adductors: 'ADDUCTORS',
  biceps_brachii: 'BICEPS',
  brachialis: 'BICEPS',
  gastrocnemius: 'CALVES',
  soleus: 'CALVES',
  tibialis_anterior: 'CALVES',
  pectoralis_major: 'CHEST',
  serratus_anterior: 'CHEST',
  brachioradialis: 'FOREARMS',
  forearm_flexors: 'FOREARMS',
  forearm_extensors: 'FOREARMS',
  forearms: 'FOREARMS',
  gluteus_maximus: 'GLUTES',
  gluteus_medius: 'GLUTES',
  hamstrings: 'HAMSTRINGS',
  latissimus_dorsi: 'LATS',
  erector_spinae: 'LOWER_BACK',
  quadratus_lumborum: 'LOWER_BACK',
  rhomboids: 'MIDDLE_BACK',
  // The rectus femoris is a hip flexor and a part of the quadriceps: the closest group of the enum.
  hip_flexors: 'QUADRICEPS',
  quadriceps: 'QUADRICEPS',
  anterior_deltoid: 'SHOULDERS',
  lateral_deltoid: 'SHOULDERS',
  posterior_deltoid: 'SHOULDERS',
  supraspinatus: 'SHOULDERS',
  trapezius: 'TRAPS',
  triceps_brachii: 'TRICEPS',
};

function mapOne<T extends string>(
  field: string,
  value: unknown,
  table: Record<string, T>,
  schema: { safeParse(v: unknown): { success: boolean } },
  unmapped: string[],
): T | null {
  if (value === undefined || value === null) return null;
  const mapped = table[key(value)];
  if (mapped && schema.safeParse(mapped).success) return mapped;
  unmapped.push(`${field}=${String(value)}`);
  return null;
}

function mapEquipment(raw: RawRepdbExercise, unmapped: string[]): EquipmentType {
  if (raw.is_bodyweight === true || raw.equipment === undefined || raw.equipment === null) {
    return 'BODY_ONLY';
  }
  return mapOne('equipment', raw.equipment, EQUIPMENT, Equipment, unmapped) ?? 'OTHER';
}

function mapMuscles(field: string, value: unknown, unmapped: string[]): MuscleGroupType[] {
  if (!Array.isArray(value)) return [];
  const out: MuscleGroupType[] = [];
  for (const item of value) {
    const mapped = mapOne(field, item, MUSCLES, MuscleGroup, unmapped);
    if (mapped && !out.includes(mapped)) out.push(mapped);
  }
  return out;
}

function mapTags(value: unknown, unmapped: string[]): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const parsed = ExerciseTag.safeParse(item);
    if (!parsed.success) {
      unmapped.push(`tags=${String(item)}`);
      continue;
    }
    if (!out.includes(parsed.data) && out.length < MAX_TAGS) out.push(parsed.data);
  }
  return out;
}

function mapMet(value: unknown, unmapped: string[]): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_MET) {
    return Math.round(value * 100) / 100;
  }
  unmapped.push(`met=${String(value)}`);
  return null;
}

/** The non-empty strings of a list, trimmed. Not a list = an empty list. */
function texts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    .map((item) => item.trim());
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Maps one RepDB row. `translation` is the pt-BR overlay of the row: its name, instructions, and tips
 * replace the English text. Without a translation, the English text stays and `untranslated` is true.
 * The description follows the same rule, with the English description as a fallback for each row.
 * Patch 2 (section 8.3): `body_part` maps to `bodyPart`. `goals` and `variation_group` are not stored.
 */
export function mapRepdbExercise(
  raw: RawRepdbExercise,
  translation?: RepdbTranslation,
): RepdbMappingResult {
  const unmapped: string[] = [];
  const sourceId = text(raw.id);
  const nameEn = text(raw.name_en);
  if (sourceId === '')
    return { exercise: null, unmapped, untranslated: false, error: 'missing id' };
  if (nameEn === '') {
    return { exercise: null, unmapped, untranslated: false, error: 'missing name_en' };
  }
  const name = translation ? translation.name.trim() : nameEn;
  if (!translation) unmapped.push('translation=missing');
  const primaryMuscles = mapMuscles('primary_muscles', raw.primary_muscles, unmapped);
  const secondaryMuscles = mapMuscles('secondary_muscles', raw.secondary_muscles, unmapped).filter(
    (group) => !primaryMuscles.includes(group),
  );
  return {
    exercise: {
      source: REPDB_SOURCE,
      sourceId,
      name,
      nameEn,
      description: text(translation?.description) || text(raw.description_en) || null,
      category: mapOne('category', raw.category, CATEGORY, ExerciseCategory, unmapped),
      level: mapOne('difficulty', raw.difficulty, LEVEL, ExerciseLevel, unmapped),
      force: mapOne('force_type', raw.force_type, FORCE, ExerciseForce, unmapped),
      mechanic: mapOne('mechanic', raw.mechanic, MECHANIC, ExerciseMechanic, unmapped),
      equipment: mapEquipment(raw, unmapped),
      primaryMuscles,
      secondaryMuscles,
      instructions: texts(translation ? translation.instructions : raw.instructions_en),
      tips: texts(translation ? translation.tips : raw.tips_en),
      tags: mapTags(raw.tags, unmapped),
      met: mapMet(raw.met, unmapped),
      isUnilateral: raw.is_unilateral === true,
      bodyPart: mapOne('body_part', raw.body_part, BODY_PART, BodyPart, unmapped),
    },
    unmapped,
    untranslated: !translation,
  };
}

/** The rows of `exercises.json` (an object with the `exercises` list). Throws when the shape is wrong. */
export function parseRepdbDataset(json: unknown): RawRepdbExercise[] {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('The RepDB file must contain a JSON object');
  }
  const rows = (json as { exercises?: unknown }).exercises;
  if (!Array.isArray(rows)) throw new Error('The RepDB file must contain an "exercises" list');
  return rows.map((row) =>
    row !== null && typeof row === 'object' ? row : {},
  ) as RawRepdbExercise[];
}

// ---------------------------------------------------------------------------
// Images (section 15.2.1): one or two flat poses for each exercise.
// ---------------------------------------------------------------------------

export type RepdbPose = 'start' | 'peak' | 'main';

/** The display order of the poses. `main` is the only pose of a stretch. */
const POSES: readonly RepdbPose[] = ['start', 'peak', 'main'];

/** pt-BR captions that the client page shows. `main` has no caption. */
export const REPDB_POSE_CAPTIONS: Record<RepdbPose, string | null> = {
  start: 'Posição inicial',
  peak: 'Posição final',
  main: null,
};

/** The only image paths that the import accepts. The path builds a URL and a local file name. */
export const REPDB_IMAGE_PATH = /^images\/flat\/[a-z0-9][a-z0-9-]{0,120}\.webp$/;

/** Section 15.2.1, term 6: the premium samples are for evaluation only. */
export const REPDB_PREMIUM_PREFIX = 'premium-samples/';

export interface RepdbImage {
  pose: RepdbPose;
  /** Display order, from 0. */
  position: number;
  /** Path relative to the root of the pinned commit. */
  path: string;
  caption: string | null;
}

export interface RepdbImagesResult {
  images: RepdbImage[];
  /** Paths that the import refuses, as `pose=path`. */
  invalid: string[];
  /** Paths in `premium-samples/`, which the import skips. */
  premium: string[];
}

/** The flat images of one row in display order. Never throws. */
export function repdbImagesOf(raw: RawRepdbExercise): RepdbImagesResult {
  const result: RepdbImagesResult = { images: [], invalid: [], premium: [] };
  const images = raw.images;
  if (images === null || typeof images !== 'object') return result;
  const flat = (images as { flat?: unknown }).flat;
  if (flat === null || typeof flat !== 'object') return result;
  for (const pose of POSES) {
    const value = (flat as Record<string, unknown>)[pose];
    if (value === undefined) continue;
    const path = typeof value === 'string' ? value.trim() : '';
    if (path.startsWith(REPDB_PREMIUM_PREFIX)) {
      result.premium.push(path);
      continue;
    }
    if (!REPDB_IMAGE_PATH.test(path) || path.includes('..')) {
      result.invalid.push(`${pose}=${String(value)}`);
      continue;
    }
    result.images.push({
      pose,
      position: result.images.length,
      path,
      caption: REPDB_POSE_CAPTIONS[pose],
    });
  }
  return result;
}

/** Additive (finding R-A12): the counts that every RepDB import keeps (the seed and the admin console). */
export interface RepdbRowTally {
  rejected: number;
  unmappedValues: Record<string, number>;
}

/** Additive (finding R-A12): one row that `mapRepdbRows` mapped. `index` is the position in the file. */
export interface MappedRepdbRow {
  index: number;
  exercise: MappedRepdbExercise;
  untranslated: boolean;
}

/**
 * Additive (finding R-A12): maps the RepDB rows one at a time, with the pt-BR translation of each row (by
 * its trimmed id). It adds the unmapped values and the rejected rows to `tally`, and calls `onReject` with
 * the index and the reason of each rejected row (no content). The rows are mapped lazily, so a caller that
 * writes each row before it reads the next one keeps the order of its logs.
 */
export function* mapRepdbRows(
  rows: readonly RawRepdbExercise[],
  translations: Readonly<Record<string, RepdbTranslation>>,
  tally: RepdbRowTally,
  onReject: (index: number, reason: string | undefined) => void,
): Generator<MappedRepdbRow> {
  for (const [index, raw] of rows.entries()) {
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    const result = mapRepdbExercise(
      raw,
      Object.hasOwn(translations, id) ? translations[id] : undefined,
    );
    for (const value of result.unmapped) {
      tally.unmappedValues[value] = (tally.unmappedValues[value] ?? 0) + 1;
    }
    if (!result.exercise) {
      tally.rejected += 1;
      onReject(index, result.error);
      continue;
    }
    yield { index, exercise: result.exercise, untranslated: result.untranslated };
  }
}

/**
 * Additive (finding R-A12): the arguments of the upsert of one platform row by `(source, sourceId)`, so a
 * new commit can be imported again without duplicates. The upsert never changes `active`: an exercise that
 * the admin disabled stays disabled.
 */
export function repdbUpsertArgs(exercise: MappedRepdbExercise) {
  const { source, sourceId, ...data } = exercise;
  return {
    where: { source_sourceId: { source, sourceId } },
    create: { source, sourceId, tenantId: null, ...data },
    update: data,
  };
}
