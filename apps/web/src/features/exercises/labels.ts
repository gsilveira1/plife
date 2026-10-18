import {
  BodyPart,
  Equipment,
  ExerciseCategory,
  ExerciseForce,
  ExerciseLevel,
  ExerciseMechanic,
  MuscleGroup,
} from '@personallife/contracts';
import { t, type TranslationKey } from '../../i18n/index.ts';

type Group = 'muscle' | 'equipment' | 'category' | 'level' | 'force' | 'mechanic' | 'bodyPart';

function label(group: Group, value: string | null | undefined): string {
  if (!value) return t('sheets.exercises.formNone');
  return t(`sheets.enums.${group}.${value}` as TranslationKey);
}

export const muscleLabel = (v: string | null | undefined) => label('muscle', v);
export const equipmentLabel = (v: string | null | undefined) => label('equipment', v);
export const categoryLabel = (v: string | null | undefined) => label('category', v);
export const levelLabel = (v: string | null | undefined) => label('level', v);
export const forceLabel = (v: string | null | undefined) => label('force', v);
export const mechanicLabel = (v: string | null | undefined) => label('mechanic', v);
/** Patch 2 (section 8.3): the RepDB body part. */
export const bodyPartLabel = (v: string | null | undefined) => label('bodyPart', v);

export interface Option {
  value: string;
  label: string;
}

const options = (values: readonly string[], group: Group): Option[] =>
  values.map((value) => ({ value, label: label(group, value) }));

export const muscleOptions = () => options(MuscleGroup.options, 'muscle');
export const equipmentOptions = () => options(Equipment.options, 'equipment');
export const categoryOptions = () => options(ExerciseCategory.options, 'category');
export const levelOptions = () => options(ExerciseLevel.options, 'level');
export const forceOptions = () => options(ExerciseForce.options, 'force');
export const mechanicOptions = () => options(ExerciseMechanic.options, 'mechanic');
export const bodyPartOptions = () => options(BodyPart.options, 'bodyPart');
