import { SaveExerciseRequest, type Exercise, type MuscleGroup } from '@personallife/contracts';
import { useNavigate } from '@tanstack/react-router';
import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Input } from '../../components/Input.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import { isHttpError, isNetworkError } from '../../services/http.ts';
import { getContainer } from '../../services/container.ts';
import { useAuth, useUi } from '../../app/hooks.ts';
import { tenantMediaApi } from '../exercise-media/api.ts';
import { MediaManager } from '../exercise-media/MediaManager.tsx';
import { useExercise, useSaveExercise } from './api.ts';
import {
  bodyPartOptions,
  categoryOptions,
  equipmentOptions,
  forceOptions,
  levelOptions,
  mechanicOptions,
  muscleOptions,
} from './labels.ts';
import { Select } from './Select.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';

interface FormState {
  name: string;
  category: string;
  level: string;
  force: string;
  mechanic: string;
  equipment: string;
  /** Patch 2: the body part. Empty = none (the request sends null). */
  bodyPart: string;
  primaryMuscles: MuscleGroup[];
  secondaryMuscles: MuscleGroup[];
  instructions: string;
  /** Old field of the contract (expand phase, section 15.8). Kept, not shown: the "Mídia" section replaces it. */
  mediaUrl: string;
}

const EMPTY: FormState = {
  name: '',
  category: '',
  level: '',
  force: '',
  mechanic: '',
  equipment: '',
  bodyPart: '',
  primaryMuscles: [],
  secondaryMuscles: [],
  instructions: '',
  mediaUrl: '',
};

function fromExercise(exercise: Exercise): FormState {
  return {
    name: exercise.name,
    category: exercise.category ?? '',
    level: exercise.level ?? '',
    force: exercise.force ?? '',
    mechanic: exercise.mechanic ?? '',
    equipment: exercise.equipment ?? '',
    bodyPart: exercise.bodyPart ?? '',
    primaryMuscles: exercise.primaryMuscles,
    secondaryMuscles: exercise.secondaryMuscles,
    instructions: exercise.instructions.join('\n'),
    mediaUrl: exercise.mediaUrl ?? '',
  };
}

/** Builds the request. Returns the field errors when the local rules fail. */
export function toSaveRequest(
  state: FormState,
): { ok: true; body: SaveExerciseRequest } | { ok: false; errors: Record<string, string> } {
  const body = SaveExerciseRequest.safeParse({
    name: state.name,
    category: state.category || null,
    level: state.level || null,
    force: state.force || null,
    mechanic: state.mechanic || null,
    equipment: state.equipment || null,
    bodyPart: state.bodyPart || null,
    primaryMuscles: state.primaryMuscles,
    secondaryMuscles: state.secondaryMuscles,
    instructions: state.instructions
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s !== ''),
    mediaUrl: state.mediaUrl.trim() === '' ? null : state.mediaUrl.trim(),
  });
  if (body.success) return { ok: true, body: body.data };
  const errors: Record<string, string> = {};
  for (const issue of body.error.issues) {
    const field = String(issue.path[0] ?? 'form');
    errors[field] =
      field === 'name'
        ? t('sheets.exercises.invalidName')
        : field === 'mediaUrl'
          ? t('sheets.exercises.invalidMediaUrl')
          : issue.message;
  }
  return { ok: false, errors };
}

function MuscleChecklist({
  label,
  selected,
  onChange,
}: {
  label: string;
  selected: MuscleGroup[];
  onChange: (next: MuscleGroup[]) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium text-text">{label}</legend>
      <div className="grid grid-cols-2 gap-1 md:grid-cols-3">
        {muscleOptions().map((o) => {
          const checked = selected.includes(o.value as MuscleGroup);
          return (
            <label key={o.value} className="flex min-h-10 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={checked}
                onChange={() =>
                  onChange(
                    checked
                      ? selected.filter((m) => m !== o.value)
                      : [...selected, o.value as MuscleGroup],
                  )
                }
                className="size-5"
              />
              {o.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export interface ExerciseFormProps {
  exerciseId?: string;
}

/** `/exercises/new` and `/exercises/:id/edit`. Platform rows are read only (403 from the API). */
export function ExerciseForm({ exerciseId }: ExerciseFormProps) {
  const existing = useExercise(exerciseId ?? null);
  if (exerciseId && existing.isPending) return <Skeleton lines={8} />;
  if (exerciseId && existing.isError)
    return (
      <EmptyState
        title={isHttpError(existing.error) ? tError(existing.error.code) : t('common.networkError')}
      />
    );
  if (exerciseId && existing.data && existing.data.tenantId === null)
    return <EmptyState title={t('sheets.exercises.platformReadOnly')} />;
  return (
    <ExerciseFormInner
      key={exerciseId ?? 'new'}
      exerciseId={exerciseId}
      initial={existing.data ? fromExercise(existing.data) : EMPTY}
      exerciseName={existing.data?.name ?? ''}
    />
  );
}

function ExerciseFormInner({
  exerciseId,
  initial,
  exerciseName,
}: {
  exerciseId: string | undefined;
  initial: FormState;
  exerciseName: string;
}) {
  const canWriteMedia = useAuth((s) => s.can('exercise-media:write'));
  const mediaApi = useMemo(() => tenantMediaApi(getContainer().http), []);
  const [state, setState] = useState<FormState>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(errors);
  const [formError, setFormError] = useState<string | null>(null);
  const save = useSaveExercise();
  const navigate = useNavigate();
  const pushToast = useUi((s) => s.pushToast);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setState((s) => ({ ...s, [key]: value }));

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = toSaveRequest(state);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    setFormError(null);
    try {
      await save.mutateAsync({ id: exerciseId, body: parsed.body });
      pushToast(t('sheets.exercises.saved'), 'success');
      void navigate({ to: '/exercises' });
    } catch (error) {
      if (isHttpError(error)) {
        const fieldErrors: Record<string, string> = {};
        for (const e of error.problem.errors ?? []) fieldErrors[e.path] = e.message;
        setErrors(fieldErrors);
        setFormError(Object.keys(fieldErrors).length ? null : tError(error.code));
      } else if (isNetworkError(error)) setFormError(t('common.networkError'));
      else setFormError(t('common.unknownError'));
    }
  };

  return (
    <>
      <PageHeader
        title={
          exerciseId ? t('sheets.exercises.formEditTitle') : t('sheets.exercises.formNewTitle')
        }
      />
      <form
        ref={formRef}
        onSubmit={(e) => void onSubmit(e)}
        noValidate
        className="flex flex-col gap-4"
      >
        {formError && (
          <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
            {formError}
          </p>
        )}
        <Input
          label={t('sheets.exercises.formName')}
          hint={t('sheets.exercises.formNameHint')}
          required
          value={state.name}
          error={errors['name']}
          onChange={(e) => set('name', e.target.value)}
        />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Select
            label={t('sheets.exercises.formCategory')}
            emptyLabel={t('sheets.exercises.formNone')}
            options={categoryOptions()}
            value={state.category}
            onChange={(e) => set('category', e.target.value)}
          />
          <Select
            label={t('sheets.exercises.formLevel')}
            emptyLabel={t('sheets.exercises.formNone')}
            options={levelOptions()}
            value={state.level}
            onChange={(e) => set('level', e.target.value)}
          />
          <Select
            label={t('sheets.exercises.formEquipment')}
            emptyLabel={t('sheets.exercises.formNone')}
            options={equipmentOptions()}
            value={state.equipment}
            onChange={(e) => set('equipment', e.target.value)}
          />
          <Select
            label={t('sheets.exercises.formForce')}
            emptyLabel={t('sheets.exercises.formNone')}
            options={forceOptions()}
            value={state.force}
            onChange={(e) => set('force', e.target.value)}
          />
          <Select
            label={t('sheets.exercises.formMechanic')}
            emptyLabel={t('sheets.exercises.formNone')}
            options={mechanicOptions()}
            value={state.mechanic}
            onChange={(e) => set('mechanic', e.target.value)}
          />
          <Select
            label={t('sheets.exercises.formBodyPart')}
            emptyLabel={t('sheets.exercises.formNone')}
            options={bodyPartOptions()}
            value={state.bodyPart}
            onChange={(e) => set('bodyPart', e.target.value)}
          />
        </div>
        <MuscleChecklist
          label={t('sheets.exercises.formPrimary')}
          selected={state.primaryMuscles}
          onChange={(v) => set('primaryMuscles', v)}
        />
        <MuscleChecklist
          label={t('sheets.exercises.formSecondary')}
          selected={state.secondaryMuscles}
          onChange={(v) => set('secondaryMuscles', v)}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor="exercise-instructions" className="text-sm font-medium text-text">
            {t('sheets.exercises.formInstructions')}
          </label>
          <textarea
            id="exercise-instructions"
            rows={6}
            value={state.instructions}
            onChange={(e) => set('instructions', e.target.value)}
            className="w-full rounded-card border border-border bg-surface-raised p-3 text-base text-text"
          />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={() => void navigate({ to: '/exercises' })}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            loading={save.isPending}
            loadingLabel={t('sheets.exercises.formSaving')}
          >
            {t('sheets.exercises.formSave')}
          </Button>
        </div>
      </form>
      {exerciseId && (
        <div className="mt-6">
          <MediaManager
            api={mediaApi}
            exerciseId={exerciseId}
            exerciseName={exerciseName}
            isPlatformExercise={false}
            canWrite={canWriteMedia}
            headingLevel={2}
          />
        </div>
      )}
    </>
  );
}
