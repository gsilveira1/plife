import { describe, expect, it } from 'vitest';
import {
  Equipment,
  ExerciseCategory,
  ExerciseTag,
  MuscleGroup,
  REPDB_COMMIT,
  REPDB_EXERCISES_URL,
  REPDB_POSE_CAPTIONS,
  REPDB_SOURCE,
  RepdbTranslationFile,
  mapRepdbExercise,
  mapRepdbRows,
  parseRepdbDataset,
  repdbImagesOf,
  repdbUpsertArgs,
} from './index.js';
import type { RawRepdbExercise, RepdbTranslation } from './index.js';

/** A complete row of the pinned commit (`ab-wheel-rollout`), with the English text only. */
const row = (overrides: Partial<RawRepdbExercise> = {}): RawRepdbExercise => ({
  id: 'ab-wheel-rollout',
  name_en: 'Ab Wheel Rollout',
  description_en: 'A core exercise rolling a wheel forward and back.',
  category: 'strength',
  force_type: 'pull',
  mechanic: 'compound',
  difficulty: 'intermediate',
  equipment: 'ab_wheel',
  body_part: 'core',
  primary_muscles: ['rectus_abdominis', 'transverse_abdominis'],
  secondary_muscles: ['anterior_deltoid', 'latissimus_dorsi', 'obliques', 'serratus_anterior'],
  goals: ['hypertrophy', 'strength'],
  tags: ['core_focus'],
  is_unilateral: false,
  is_bodyweight: false,
  instructions_en: ['Kneel on the floor.', '  Roll the wheel forward.  ', ''],
  tips_en: ['Brace the core.'],
  met: 6,
  images: {
    flat: {
      start: 'images/flat/ab-wheel-rollout-start.webp',
      peak: 'images/flat/ab-wheel-rollout-peak.webp',
    },
  },
  variation_group: 'ab-rollout',
  ...overrides,
});

const translation: RepdbTranslation = {
  name: 'Abdominal com roda',
  description: 'Exercício de core.',
  instructions: ['Ajoelhe-se no chão.', 'Role a roda para frente.'],
  tips: ['Contraia o core.'],
};

describe('RepDB constants', () => {
  it('pins the data file to one commit', () => {
    expect(REPDB_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    expect(REPDB_EXERCISES_URL).toBe(
      `https://raw.githubusercontent.com/RepDB/exercise-dataset/${REPDB_COMMIT}/exercises.json`,
    );
  });
});

describe('mapRepdbExercise', () => {
  it('maps a complete row with the pt-BR overlay', () => {
    const result = mapRepdbExercise(row(), translation);
    expect(result.untranslated).toBe(false);
    expect(result.unmapped).toEqual([]);
    expect(result.exercise).toEqual({
      source: REPDB_SOURCE,
      sourceId: 'ab-wheel-rollout',
      name: 'Abdominal com roda',
      nameEn: 'Ab Wheel Rollout',
      description: 'Exercício de core.',
      category: 'STRENGTH',
      level: 'INTERMEDIATE',
      force: 'PULL',
      mechanic: 'COMPOUND',
      equipment: 'OTHER',
      primaryMuscles: ['ABDOMINALS'],
      secondaryMuscles: ['SHOULDERS', 'LATS', 'CHEST'],
      instructions: ['Ajoelhe-se no chão.', 'Role a roda para frente.'],
      tips: ['Contraia o core.'],
      tags: ['core_focus'],
      met: 6,
      isUnilateral: false,
      bodyPart: 'CORE',
    });
  });

  it('keeps the English text and reports the row when the translation is missing', () => {
    const result = mapRepdbExercise(row());
    expect(result.untranslated).toBe(true);
    expect(result.unmapped).toEqual(['translation=missing']);
    expect(result.exercise).toMatchObject({
      name: 'Ab Wheel Rollout',
      nameEn: 'Ab Wheel Rollout',
      description: 'A core exercise rolling a wheel forward and back.',
      instructions: ['Kneel on the floor.', 'Roll the wheel forward.'],
      tips: ['Brace the core.'],
    });
  });

  it('uses the English description when the translation has no description', () => {
    const { description: _unused, ...withoutDescription } = translation;
    expect(mapRepdbExercise(row(), withoutDescription).exercise?.description).toBe(
      'A core exercise rolling a wheel forward and back.',
    );
    expect(
      mapRepdbExercise(row({ description_en: '  ' }), { ...translation, description: ' ' }).exercise
        ?.description,
    ).toBeNull();
  });

  it.each([
    ['missing id', { id: undefined }],
    ['missing id', { id: '   ' }],
    ['missing id', { id: 42 }],
    ['missing name_en', { name_en: undefined }],
    ['missing name_en', { name_en: '' }],
  ])('rejects a row with %s and never throws', (error, overrides) => {
    const result = mapRepdbExercise(row(overrides as Partial<RawRepdbExercise>), translation);
    expect(result.exercise).toBeNull();
    expect(result.error).toBe(error);
  });

  it('accepts a row that is almost empty', () => {
    const result = mapRepdbExercise({ id: 'x', name_en: 'X' });
    expect(result.exercise).toMatchObject({
      description: null,
      category: null,
      level: null,
      force: null,
      mechanic: null,
      equipment: 'BODY_ONLY',
      primaryMuscles: [],
      secondaryMuscles: [],
      instructions: [],
      tips: [],
      tags: [],
      met: null,
      isUnilateral: false,
      bodyPart: null,
    });
  });

  // The distinct values of the pinned commit (643 rows).
  it.each([
    ['strength', 'STRENGTH'],
    ['cardio', 'CARDIO'],
    ['stretching', 'STRETCHING'],
    ['plyometrics', 'PLYOMETRICS'],
    ['olympic', 'OLYMPIC_WEIGHTLIFTING'],
  ])('maps the category %s to %s', (value, expected) => {
    expect(ExerciseCategory.parse(expected)).toBe(expected);
    expect(mapRepdbExercise(row({ category: value }), translation).exercise?.category).toBe(
      expected,
    );
  });

  it.each([
    ['beginner', 'BEGINNER'],
    ['intermediate', 'INTERMEDIATE'],
    ['advanced', 'EXPERT'],
  ])('maps the difficulty %s to the level %s', (value, expected) => {
    expect(mapRepdbExercise(row({ difficulty: value }), translation).exercise?.level).toBe(
      expected,
    );
  });

  it.each([
    ['pull', 'PULL'],
    ['push', 'PUSH'],
    ['static', 'STATIC'],
    ['dynamic', 'DYNAMIC'],
  ])('maps the force_type %s to %s', (value, expected) => {
    expect(mapRepdbExercise(row({ force_type: value }), translation).exercise?.force).toBe(
      expected,
    );
  });

  it.each([
    ['compound', 'COMPOUND'],
    ['isolation', 'ISOLATION'],
  ])('maps the mechanic %s to %s', (value, expected) => {
    expect(mapRepdbExercise(row({ mechanic: value }), translation).exercise?.mechanic).toBe(
      expected,
    );
  });

  it.each([
    ['barbell', 'BARBELL'],
    ['trap_bar', 'BARBELL'],
    ['dumbbell', 'DUMBBELL'],
    ['ez_bar', 'E_Z_CURL_BAR'],
    ['cable', 'CABLE'],
    ['kettlebell', 'KETTLEBELLS'],
    ['loop_band', 'BANDS'],
    ['resistance_band', 'BANDS'],
    ['stability_ball', 'EXERCISE_BALL'],
    ['slam_ball', 'MEDICINE_BALL'],
    ['ab_crunch_machine', 'MACHINE'],
    ['air_bike', 'MACHINE'],
    ['assisted_pullup_machine', 'MACHINE'],
    ['back_extension_machine', 'MACHINE'],
    ['bicep_curl_machine', 'MACHINE'],
    ['chest_fly_machine', 'MACHINE'],
    ['chest_press_machine', 'MACHINE'],
    ['dip_machine', 'MACHINE'],
    ['donkey_calf_raise_machine', 'MACHINE'],
    ['elliptical', 'MACHINE'],
    ['glute_ham_developer', 'MACHINE'],
    ['hack_squat', 'MACHINE'],
    ['hip_abduction_machine', 'MACHINE'],
    ['hip_adduction_machine', 'MACHINE'],
    ['hip_thrust_machine', 'MACHINE'],
    ['lat_pulldown_machine', 'MACHINE'],
    ['leg_curl', 'MACHINE'],
    ['leg_extension', 'MACHINE'],
    ['leg_press', 'MACHINE'],
    ['pec_deck', 'MACHINE'],
    ['plate_loaded_dip_machine', 'MACHINE'],
    ['plate_loaded_lateral_raise_machine', 'MACHINE'],
    ['preacher_curl_machine', 'MACHINE'],
    ['reverse_fly_machine', 'MACHINE'],
    ['rower', 'MACHINE'],
    ['seated_calf_raise_machine', 'MACHINE'],
    ['seated_row_machine', 'MACHINE'],
    ['shoulder_press_machine', 'MACHINE'],
    ['shrug_machine', 'MACHINE'],
    ['ski_erg', 'MACHINE'],
    ['smith_machine', 'MACHINE'],
    ['stair_climber', 'MACHINE'],
    ['standing_calf_raise_machine', 'MACHINE'],
    ['stationary_bike', 'MACHINE'],
    ['treadmill', 'MACHINE'],
    ['tricep_extension_machine', 'MACHINE'],
    ['ab_wheel', 'OTHER'],
    ['battle_rope', 'OTHER'],
    ['climbing_rope', 'OTHER'],
    ['dip_station', 'OTHER'],
    ['flat_bench', 'OTHER'],
    ['jump_rope', 'OTHER'],
    ['plates', 'OTHER'],
    ['plyo_box', 'OTHER'],
    ['pull_up_bar', 'OTHER'],
    ['rings', 'OTHER'],
    ['sled', 'OTHER'],
    ['suspension_trainer', 'OTHER'],
    ['wrist_roller', 'OTHER'],
  ])('maps the equipment %s to %s without a report', (value, expected) => {
    expect(Equipment.parse(expected)).toBe(expected);
    const result = mapRepdbExercise(row({ equipment: value }), translation);
    expect(result.exercise?.equipment).toBe(expected);
    expect(result.unmapped).toEqual([]);
  });

  it('maps an absent equipment and a body weight row to BODY_ONLY', () => {
    expect(mapRepdbExercise(row({ equipment: undefined }), translation).exercise?.equipment).toBe(
      'BODY_ONLY',
    );
    expect(
      mapRepdbExercise(row({ equipment: 'pull_up_bar', is_bodyweight: true }), translation).exercise
        ?.equipment,
    ).toBe('BODY_ONLY');
  });

  it('maps an unknown equipment to OTHER and reports it', () => {
    const result = mapRepdbExercise(row({ equipment: 'hover_board' }), translation);
    expect(result.exercise?.equipment).toBe('OTHER');
    expect(result.unmapped).toEqual(['equipment=hover_board']);
  });

  it.each([
    ['rectus_abdominis', 'ABDOMINALS'],
    ['transverse_abdominis', 'ABDOMINALS'],
    ['obliques', 'ABDOMINALS'],
    ['abductors', 'ABDUCTORS'],
    ['adductors', 'ADDUCTORS'],
    ['biceps_brachii', 'BICEPS'],
    ['brachialis', 'BICEPS'],
    ['gastrocnemius', 'CALVES'],
    ['soleus', 'CALVES'],
    ['tibialis_anterior', 'CALVES'],
    ['pectoralis_major', 'CHEST'],
    ['serratus_anterior', 'CHEST'],
    ['brachioradialis', 'FOREARMS'],
    ['forearm_flexors', 'FOREARMS'],
    ['forearm_extensors', 'FOREARMS'],
    ['forearms', 'FOREARMS'],
    ['gluteus_maximus', 'GLUTES'],
    ['gluteus_medius', 'GLUTES'],
    ['hamstrings', 'HAMSTRINGS'],
    ['latissimus_dorsi', 'LATS'],
    ['erector_spinae', 'LOWER_BACK'],
    ['quadratus_lumborum', 'LOWER_BACK'],
    ['rhomboids', 'MIDDLE_BACK'],
    ['hip_flexors', 'QUADRICEPS'],
    ['quadriceps', 'QUADRICEPS'],
    ['anterior_deltoid', 'SHOULDERS'],
    ['lateral_deltoid', 'SHOULDERS'],
    ['posterior_deltoid', 'SHOULDERS'],
    ['supraspinatus', 'SHOULDERS'],
    ['trapezius', 'TRAPS'],
    ['triceps_brachii', 'TRICEPS'],
  ])('maps the muscle %s to %s', (value, expected) => {
    expect(MuscleGroup.parse(expected)).toBe(expected);
    const result = mapRepdbExercise(
      row({ primary_muscles: [value], secondary_muscles: [] }),
      translation,
    );
    expect(result.exercise?.primaryMuscles).toEqual([expected]);
    expect(result.unmapped).toEqual([]);
  });

  it('removes duplicates, drops the primary groups from the secondary list, and reports unknowns', () => {
    const result = mapRepdbExercise(
      row({
        primary_muscles: ['gluteus_maximus', 'gluteus_medius', 'quadriceps'],
        secondary_muscles: ['gluteus_medius', 'hamstrings', 'soleus', 'gastrocnemius', 'spleen'],
      }),
      translation,
    );
    expect(result.exercise?.primaryMuscles).toEqual(['GLUTES', 'QUADRICEPS']);
    expect(result.exercise?.secondaryMuscles).toEqual(['HAMSTRINGS', 'CALVES']);
    expect(result.unmapped).toEqual(['secondary_muscles=spleen']);
  });

  it('reports the values of category, difficulty, force_type, and mechanic without a mapping', () => {
    const result = mapRepdbExercise(
      row({ category: 'yoga', difficulty: 'elite', force_type: 'twist', mechanic: 'hybrid' }),
      translation,
    );
    expect(result.exercise).toMatchObject({
      category: null,
      level: null,
      force: null,
      mechanic: null,
    });
    expect(result.unmapped).toEqual([
      'category=yoga',
      'difficulty=elite',
      'force_type=twist',
      'mechanic=hybrid',
    ]);
  });

  it.each([
    'core_focus',
    'lower_back_safe',
    'shoulder_safe',
    'no_axial_load',
    'knee_safe',
    'leg_day',
    'pull_day',
    'mobility',
    'stretching',
    'warm_up',
    'glute_focus',
    'requires_bench',
    'arm_day',
    'rehab',
    'core',
    'push_day',
    'grip_focus',
    'full_body',
    'conditioning',
    'bodyweight',
    'calisthenics',
    'powerlifting',
    'big_three',
    'back_day',
    'shoulder_focus',
    'shoulder_stability',
    'chest_focus',
    'calf_focus',
    'cardio',
    'ballistic',
    'back_focus',
  ])('keeps the RepDB tag %s (valid ExerciseTag)', (tag) => {
    expect(ExerciseTag.parse(tag)).toBe(tag);
    expect(mapRepdbExercise(row({ tags: [tag] }), translation).exercise?.tags).toEqual([tag]);
  });

  it('drops and reports a tag that is not a valid ExerciseTag, and removes duplicates', () => {
    const result = mapRepdbExercise(
      row({ tags: ['knee_safe', 'Knee Safe!', 'knee_safe', 7] }),
      translation,
    );
    expect(result.exercise?.tags).toEqual(['knee_safe']);
    expect(result.unmapped).toEqual(['tags=Knee Safe!', 'tags=7']);
  });

  it.each([
    [6, 6],
    [11.8, 11.8],
    [3.456, 3.46],
  ])('keeps the met %s as %s', (value, expected) => {
    expect(mapRepdbExercise(row({ met: value }), translation).exercise?.met).toBe(expected);
  });

  it.each([[0], [-1], [1000], ['6'], [Number.NaN]])(
    'reports the met %s as a bad value',
    (value) => {
      const result = mapRepdbExercise(row({ met: value }), translation);
      expect(result.exercise?.met).toBeNull();
      expect(result.unmapped).toEqual([`met=${String(value)}`]);
    },
  );

  // Patch 2 (section 8.3): the nine values of the pinned commit.
  it.each([
    ['core', 'CORE'],
    ['full_body', 'FULL_BODY'],
    ['back', 'BACK'],
    ['chest', 'CHEST'],
    ['shoulders', 'SHOULDERS'],
    ['upper_arms', 'UPPER_ARMS'],
    ['lower_arms', 'LOWER_ARMS'],
    ['upper_legs', 'UPPER_LEGS'],
    ['Lower_Legs ', 'LOWER_LEGS'],
  ])('maps the body part %s to %s', (value, expected) => {
    expect(mapRepdbExercise(row({ body_part: value }), translation).exercise?.bodyPart).toBe(
      expected,
    );
  });

  it('reports an unknown body part and keeps the row', () => {
    const result = mapRepdbExercise(row({ body_part: 'neck' }), translation);
    expect(result.exercise?.bodyPart).toBeNull();
    expect(result.unmapped).toEqual(['body_part=neck']);
  });

  it('reads is_unilateral as a strict boolean', () => {
    expect(mapRepdbExercise(row({ is_unilateral: true }), translation).exercise?.isUnilateral).toBe(
      true,
    );
    expect(
      mapRepdbExercise(row({ is_unilateral: 'true' }), translation).exercise?.isUnilateral,
    ).toBe(false);
  });
});

describe('parseRepdbDataset', () => {
  it('returns the list of the exercises object', () => {
    expect(parseRepdbDataset({ name: 'RepDB', exercises: [{ id: 'a' }, null] })).toEqual([
      { id: 'a' },
      {},
    ]);
  });

  it.each([[[]], [null], ['text'], [{ exercises: {} }]])('throws for %j', (json) => {
    expect(() => parseRepdbDataset(json)).toThrow(/RepDB file/);
  });
});

describe('RepdbTranslationFile', () => {
  it('accepts the overlay shape and refuses another source', () => {
    const file = {
      source: REPDB_SOURCE,
      commit: REPDB_COMMIT,
      language: 'pt-BR',
      note: 'machine translation',
      exercises: { 'ab-wheel-rollout': translation },
    };
    expect(RepdbTranslationFile.parse(file).exercises['ab-wheel-rollout']?.name).toBe(
      'Abdominal com roda',
    );
    expect(RepdbTranslationFile.safeParse({ ...file, source: 'other' }).success).toBe(false);
    expect(
      RepdbTranslationFile.safeParse({ ...file, exercises: { a: { name: '' } } }).success,
    ).toBe(false);
  });
});

describe('repdbImagesOf', () => {
  it('returns start and peak in order with the pt-BR captions', () => {
    expect(repdbImagesOf(row())).toEqual({
      images: [
        {
          pose: 'start',
          position: 0,
          path: 'images/flat/ab-wheel-rollout-start.webp',
          caption: 'Posição inicial',
        },
        {
          pose: 'peak',
          position: 1,
          path: 'images/flat/ab-wheel-rollout-peak.webp',
          caption: 'Posição final',
        },
      ],
      invalid: [],
      premium: [],
    });
  });

  it('returns the main pose of a stretch without a caption', () => {
    const result = repdbImagesOf(
      row({ images: { flat: { main: 'images/flat/butterfly-stretch-main.webp' } } }),
    );
    expect(REPDB_POSE_CAPTIONS.main).toBeNull();
    expect(result.images).toEqual([
      {
        pose: 'main',
        position: 0,
        path: 'images/flat/butterfly-stretch-main.webp',
        caption: null,
      },
    ]);
  });

  it('skips the premium samples and refuses a path outside images/flat', () => {
    const result = repdbImagesOf(
      row({
        images: {
          flat: {
            start: 'premium-samples/x-start.webp',
            peak: '../../etc/passwd',
            main: 'images/flat/ok-main.webp',
          },
        },
      }),
    );
    expect(result.premium).toEqual(['premium-samples/x-start.webp']);
    expect(result.invalid).toEqual(['peak=../../etc/passwd']);
    expect(result.images.map((image) => [image.pose, image.position])).toEqual([['main', 0]]);
  });

  it.each([[undefined], [null], ['x'], [{}], [{ flat: null }]])(
    'returns no image for images=%j',
    (images) => {
      expect(repdbImagesOf(row({ images })).images).toEqual([]);
    },
  );
});

describe('mapRepdbRows (finding R-A12)', () => {
  const translations: Record<string, RepdbTranslation> = {
    'ab-wheel-rollout': {
      name: 'Abdominal com roda',
      instructions: ['Role a roda.'],
      tips: [],
    },
  };

  it('maps the rows lazily, with the translation of the trimmed id, and counts the rejected rows', () => {
    const tally = { rejected: 0, unmappedValues: {} as Record<string, number> };
    const rejected: [number, string | undefined][] = [];
    const rows = [row({ id: ' ab-wheel-rollout ' }), row({ id: '' }), row({ id: 'crunches' })];
    const mapped = mapRepdbRows(rows, translations, tally, (index, reason) =>
      rejected.push([index, reason]),
    );
    const first = mapped.next();
    expect(first.value).toMatchObject({ index: 0, untranslated: false });
    expect(first.value && first.value.exercise.name).toBe('Abdominal com roda');
    // Lazy: the next rows are not mapped yet.
    expect(tally.rejected).toBe(0);
    const rest = [...mapped];
    expect(rest.map((item) => [item.index, item.untranslated])).toEqual([[2, true]]);
    expect(rejected).toEqual([[1, 'missing id']]);
    expect(tally).toEqual({ rejected: 1, unmappedValues: { 'translation=missing': 1 } });
  });

  it('does not take a translation from the prototype of the overlay object', () => {
    const tally = { rejected: 0, unmappedValues: {} as Record<string, number> };
    const [item] = [...mapRepdbRows([row({ id: 'constructor' })], {}, tally, () => undefined)];
    expect(item?.untranslated).toBe(true);
  });
});

describe('repdbUpsertArgs (finding R-A12)', () => {
  it('upserts a platform row by source and source id, and never writes `active`', () => {
    const exercise = mapRepdbExercise(row()).exercise!;
    const args = repdbUpsertArgs(exercise);
    const { source, sourceId, ...data } = exercise;
    expect(args).toEqual({
      where: { source_sourceId: { source, sourceId } },
      create: { source, sourceId, tenantId: null, ...data },
      update: data,
    });
    expect(args.update).not.toHaveProperty('active');
    expect(args.create).not.toHaveProperty('active');
  });
});
