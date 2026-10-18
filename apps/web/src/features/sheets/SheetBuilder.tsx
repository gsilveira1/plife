import type { Exercise, Sheet, SheetWithExercises } from '@personallife/contracts';
import { useEffect, useReducer, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { Modal } from '../../components/Modal.tsx';
import { t, tError } from '../../i18n/index.ts';
import { isHttpError, isNetworkError } from '../../services/http.ts';
import { cn } from '../../utils/cn.ts';
import { useUi } from '../../app/hooks.ts';
import { ExercisePicker } from '../exercises/ExercisePicker.tsx';
import { useCreateSheet, useUpdateSheet } from './api.ts';
import { BuilderThumb, type KnownExercise } from './BuilderThumb.tsx';
import {
  builderReducer,
  emptyBuilder,
  fromSheet,
  sameContent,
  toRequest,
  validateBuilder,
  type BuilderItem,
} from './builder.ts';
import { clearDraft, draftKey, loadDraft, useAutosaveDraft } from './draftStorage.ts';

export type SheetBuilderProps =
  | { mode: 'create'; clientId: string; onSaved: (sheet: Sheet) => void }
  | {
      mode: 'edit';
      sheet: SheetWithExercises;
      onSaved: (sheet: Sheet) => void;
      onReload: () => void;
    };

/**
 * The sheet builder: header, workouts as tabs, items with the prescription. Every change is saved to
 * IndexedDB; a restored draft shows a banner. Save sends the whole sheet (full replace) with the version.
 */
export function SheetBuilder(props: SheetBuilderProps) {
  const key =
    props.mode === 'edit'
      ? draftKey({ sheetId: props.sheet.id })
      : draftKey({ clientId: props.clientId });
  const version = props.mode === 'edit' ? props.sheet.version : null;
  const [state, dispatch] = useReducer(
    builderReducer,
    props.mode === 'edit' ? props.sheet : null,
    (sheet) => (sheet ? fromSheet(sheet) : emptyBuilder()),
  );
  const [ready, setReady] = useState(false);
  const [restored, setRestored] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [conflict, setConflict] = useState(false);
  const [picking, setPicking] = useState(false);
  /** Media and muscles of the exercises, for the thumbnails (section 15.4). */
  const [known, setKnown] = useState<Map<string, KnownExercise>>(
    () =>
      new Map(
        props.mode === 'edit'
          ? props.sheet.exercises.map((e) => [
              e.id,
              { media: e.media, primaryMuscles: e.primaryMuscles },
            ])
          : [],
      ),
  );
  const pushToast = useUi((s) => s.pushToast);
  const create = useCreateSheet();
  const update = useUpdateSheet();
  const busy = create.isPending || update.isPending;

  useEffect(() => {
    let cancelled = false;
    void loadDraft(key).then((draft) => {
      if (cancelled) return;
      if (draft && draft.version === version && !sameContent(draft.state, state)) {
        dispatch({ type: 'replace', state: { ...draft.state, activeWorkout: 0 } });
        setRestored(true);
      }
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
    // The draft is read once, when the builder mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const autosave = useAutosaveDraft(key, state, version, ready);

  const discardDraft = () => {
    void clearDraft(key);
    dispatch({
      type: 'replace',
      state: props.mode === 'edit' ? fromSheet(props.sheet) : emptyBuilder(),
    });
    setRestored(false);
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const local = validateBuilder(state);
    setErrors(local);
    if (local.length > 0) return;
    const body = toRequest(state);
    try {
      const saved =
        props.mode === 'edit'
          ? await update.mutateAsync({
              id: props.sheet.id,
              body: { ...body, version: props.sheet.version },
            })
          : await create.mutateAsync({ clientId: props.clientId, body });
      // Stop the autosave first: a pending timer must not write the saved sheet back as a draft.
      await autosave.stopAndClear();
      pushToast(t('sheets.builder.saved'), 'success');
      props.onSaved(saved);
    } catch (error) {
      if (isHttpError(error, 'VERSION_CONFLICT')) setConflict(true);
      else if (isHttpError(error))
        setErrors(
          error.problem.errors?.map((e) => `${e.path}: ${e.message}`) ?? [tError(error.code)],
        );
      else if (isNetworkError(error)) setErrors([t('common.networkError')]);
      else setErrors([t('common.unknownError')]);
    }
  };

  const workout = state.workouts[state.activeWorkout];
  const header = (field: 'name' | 'goal' | 'validUntil') => (e: { target: { value: string } }) =>
    dispatch({ type: 'setHeader', field, value: e.target.value });

  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-4">
      {restored && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-primary-soft p-3 text-sm text-primary-soft-fg"
        >
          <span>{t('sheets.builder.draftRestored')}</span>
          <Button variant="ghost" onClick={discardDraft}>
            {t('sheets.builder.discardDraft')}
          </Button>
        </div>
      )}
      {errors.length > 0 && (
        <ul
          role="alert"
          className="list-disc rounded-card bg-danger-soft p-3 pl-7 text-sm text-danger-soft-fg"
        >
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Input
          label={t('sheets.builder.name')}
          required
          value={state.name}
          onChange={header('name')}
          className="md:col-span-2"
        />
        <Input
          label={t('sheets.builder.validUntil')}
          type="date"
          value={state.validUntil}
          onChange={header('validUntil')}
        />
        <Input
          label={t('sheets.builder.goal')}
          value={state.goal}
          onChange={header('goal')}
          className="md:col-span-3"
        />
      </div>

      <section aria-label={t('sheets.builder.workoutsLabel')} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label={t('sheets.builder.workoutsLabel')}
            className="flex flex-wrap gap-1"
          >
            {state.workouts.map((w, i) => (
              <button
                key={w.id}
                type="button"
                role="tab"
                id={`tab-${w.id}`}
                aria-selected={i === state.activeWorkout}
                aria-controls={`panel-${w.id}`}
                onClick={() => dispatch({ type: 'selectWorkout', index: i })}
                className={cn(
                  'min-h-10 rounded-card border px-3 text-sm font-medium',
                  i === state.activeWorkout
                    ? 'border-primary bg-primary text-primary-fg'
                    : 'border-border bg-surface-raised text-text',
                )}
              >
                {w.name || nextName(i)}
              </button>
            ))}
          </div>
          <Button variant="secondary" onClick={() => dispatch({ type: 'addWorkout' })}>
            {t('sheets.builder.addWorkout')}
          </Button>
        </div>
        {!workout && <p className="text-sm text-text-muted">{t('sheets.builder.noWorkouts')}</p>}
        {workout && (
          <div
            role="tabpanel"
            id={`panel-${workout.id}`}
            aria-labelledby={`tab-${workout.id}`}
            className="flex flex-col gap-3 rounded-card border border-border bg-surface-raised p-3"
          >
            <div className="flex flex-wrap items-end gap-2">
              <Input
                label={t('sheets.builder.workoutName')}
                value={workout.name}
                onChange={(e) =>
                  dispatch({
                    type: 'renameWorkout',
                    index: state.activeWorkout,
                    name: e.target.value,
                  })
                }
                className="min-w-40 flex-1"
              />
              <Button
                variant="ghost"
                aria-label={t('sheets.builder.moveWorkoutUp', { name: workout.name })}
                disabled={state.activeWorkout === 0}
                onClick={() =>
                  dispatch({ type: 'moveWorkout', index: state.activeWorkout, direction: -1 })
                }
              >
                ↑
              </Button>
              <Button
                variant="ghost"
                aria-label={t('sheets.builder.moveWorkoutDown', { name: workout.name })}
                disabled={state.activeWorkout === state.workouts.length - 1}
                onClick={() =>
                  dispatch({ type: 'moveWorkout', index: state.activeWorkout, direction: 1 })
                }
              >
                ↓
              </Button>
              <Button
                variant="danger"
                aria-label={t('sheets.builder.removeWorkoutNamed', { name: workout.name })}
                onClick={() => dispatch({ type: 'removeWorkout', index: state.activeWorkout })}
              >
                {t('sheets.builder.removeWorkout')}
              </Button>
            </div>
            {workout.items.length === 0 && (
              <p className="text-sm text-text-muted">{t('sheets.builder.noItems')}</p>
            )}
            <ol className="flex flex-col gap-2">
              {workout.items.map((item, i) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  thumb={
                    <BuilderThumb
                      exerciseId={item.exerciseId}
                      exerciseName={item.exerciseName}
                      known={known.get(item.exerciseId)}
                    />
                  }
                  index={i}
                  count={workout.items.length}
                  onChange={(patch) =>
                    dispatch({
                      type: 'updateItem',
                      workoutIndex: state.activeWorkout,
                      itemIndex: i,
                      patch,
                    })
                  }
                  onMove={(direction) =>
                    dispatch({
                      type: 'moveItem',
                      workoutIndex: state.activeWorkout,
                      itemIndex: i,
                      direction,
                    })
                  }
                  onRemove={() =>
                    dispatch({
                      type: 'removeItem',
                      workoutIndex: state.activeWorkout,
                      itemIndex: i,
                    })
                  }
                />
              ))}
            </ol>
            <Button variant="secondary" onClick={() => setPicking(true)}>
              {t('sheets.builder.addItem')}
            </Button>
          </div>
        )}
      </section>

      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button type="submit" loading={busy} loadingLabel={t('sheets.builder.saving')}>
          {t('sheets.builder.save')}
        </Button>
      </div>

      <ExercisePicker
        open={picking}
        onClose={() => setPicking(false)}
        onPick={(exercise: Exercise) => {
          setKnown((current) =>
            current.has(exercise.id)
              ? current
              : new Map(current).set(exercise.id, { primaryMuscles: exercise.primaryMuscles }),
          );
          dispatch({
            type: 'addItem',
            workoutIndex: state.activeWorkout,
            exercise: { id: exercise.id, name: exercise.name },
          });
        }}
      />

      <Modal
        open={conflict}
        title={t('sheets.builder.conflictTitle')}
        onClose={() => setConflict(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConflict(false)}>
              {t('sheets.builder.cancel')}
            </Button>
            {props.mode === 'edit' && (
              <Button
                onClick={() => {
                  setConflict(false);
                  void clearDraft(key);
                  props.onReload();
                }}
              >
                {t('sheets.builder.conflictReload')}
              </Button>
            )}
          </>
        }
      >
        <p className="text-sm">{t('sheets.builder.conflictBody')}</p>
      </Modal>
    </form>
  );
}

function nextName(index: number): string {
  return `Treino ${String.fromCharCode(65 + (index % 26))}`;
}

interface ItemRowProps {
  item: BuilderItem;
  /** The thumbnail next to the exercise name (section 15.4). */
  thumb: ReactNode;
  index: number;
  count: number;
  onChange: (patch: Partial<Omit<BuilderItem, 'id' | 'exerciseId' | 'exerciseName'>>) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}

function ItemRow({ item, thumb, index, count, onChange, onMove, onRemove }: ItemRowProps) {
  const name = item.exerciseName;
  return (
    <li className="flex flex-col gap-2 rounded-card border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-semibold text-text">
          {thumb}
          <span>
            {index + 1}. {name}
          </span>
        </span>
        <span className="flex gap-1">
          <Button
            variant="ghost"
            aria-label={t('sheets.builder.moveItemUp', { name })}
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            ↑
          </Button>
          <Button
            variant="ghost"
            aria-label={t('sheets.builder.moveItemDown', { name })}
            disabled={index === count - 1}
            onClick={() => onMove(1)}
          >
            ↓
          </Button>
          <Button
            variant="ghost"
            aria-label={t('sheets.builder.removeItem', { name })}
            onClick={onRemove}
          >
            ×
          </Button>
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Input
          label={t('sheets.builder.sets')}
          type="number"
          inputMode="numeric"
          min={1}
          max={20}
          value={String(item.sets)}
          onChange={(e) => onChange({ sets: Number(e.target.value) })}
        />
        <Input
          label={t('sheets.builder.reps')}
          value={item.reps}
          onChange={(e) => onChange({ reps: e.target.value })}
        />
        <Input
          label={t('sheets.builder.load')}
          value={item.load}
          onChange={(e) => onChange({ load: e.target.value })}
        />
        <Input
          label={t('sheets.builder.rest')}
          type="number"
          inputMode="numeric"
          min={0}
          max={1800}
          value={item.restSeconds}
          onChange={(e) => onChange({ restSeconds: e.target.value })}
        />
        <Input
          label={t('sheets.builder.notes')}
          value={item.notes}
          onChange={(e) => onChange({ notes: e.target.value })}
          className="col-span-2 md:col-span-4"
        />
      </div>
    </li>
  );
}
