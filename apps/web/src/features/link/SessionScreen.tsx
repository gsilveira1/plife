import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { SheetWithExercises, Workout, WorkoutExercise } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { Modal } from '../../components/Modal.tsx';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import type { LoggedSet } from '../../stores/workoutSessionStore.ts';
import { parseLoadPrescription, parseRepsPrescription } from '../training/prescription.ts';
import { RestTimer } from './RestTimer.tsx';
import { Stepper } from './Stepper.tsx';
import { finishWorkout, logSet, type WorkoutPorts } from './workoutActions.ts';

const DEFAULT_REST_SECONDS = 60;
const LONG_PRESS_MS = 500;

export interface SessionScreenProps {
  container: Container;
  sheet: SheetWithExercises;
  workout: Workout;
  /** Called after the session is finished (the tab shows the chooser again). */
  onFinished?: () => void;
}

export { parseLoadPrescription, parseRepsPrescription };

interface SetDefaults {
  reps: number;
  load: number;
}

function defaultsFor(item: WorkoutExercise, logged: LoggedSet[]): SetDefaults {
  const last = logged[logged.length - 1];
  return {
    reps: last?.reps ?? parseRepsPrescription(item.reps) ?? 10,
    load: last?.load ?? parseLoadPrescription(item.load) ?? 0,
  };
}

interface SetRowProps {
  /** Position of the set in the workout. The pending "mark done" button carries it in `data-set-order`. */
  order: number;
  setNumber: number;
  logged: LoggedSet | undefined;
  defaults: SetDefaults;
  onDone: (values: SetDefaults) => void;
}

function SetRow({ order, setNumber, logged, defaults, onDone }: SetRowProps) {
  const valuesId = useId();
  const [editing, setEditing] = useState(false);
  const editorRef = useRef<HTMLLIElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  /** Set by a user action that swaps the view of the row: the next render moves the focus. */
  const focusTarget = useRef<'editor' | 'edit-button' | null>(null);

  useEffect(() => {
    const target = focusTarget.current;
    if (!target) return;
    focusTarget.current = null;
    if (target === 'editor') editorRef.current?.querySelector<HTMLInputElement>('input')?.focus();
    else editButtonRef.current?.focus();
  });

  const openEditor = () => {
    focusTarget.current = 'editor';
    setValues(defaults);
    setEditing(true);
  };
  const [values, setValues] = useState(defaults);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);

  const startPress = () => {
    longPressed.current = false;
    pressTimer.current = setTimeout(() => {
      longPressed.current = true;
      openEditor();
    }, LONG_PRESS_MS);
  };
  const endPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };

  if (logged) {
    return (
      <li
        aria-label={t('training.setDone', { number: setNumber })}
        className="flex min-h-14 items-center justify-between rounded-card bg-success-soft px-4 text-success-soft-fg"
      >
        <span className="font-semibold">{t('training.setLabel', { number: setNumber })}</span>
        <span className="tabular-nums">
          {logged.load === null
            ? t('training.setValuesNoLoad', { reps: logged.reps ?? 0 })
            : t('training.setValues', { reps: logged.reps ?? 0, load: logged.load })}
        </span>
      </li>
    );
  }

  if (editing) {
    return (
      <li
        ref={editorRef}
        className="flex flex-col gap-3 rounded-card border border-primary bg-surface-raised p-3"
      >
        <p className="font-semibold text-text">{t('training.setLabel', { number: setNumber })}</p>
        <Stepper
          label={t('training.reps')}
          value={values.reps}
          onChange={(reps) => setValues((v) => ({ ...v, reps }))}
          min={0}
          max={1000}
        />
        <Stepper
          label={t('training.loadKg')}
          value={values.load}
          onChange={(load) => setValues((v) => ({ ...v, load }))}
          step={2.5}
          min={0}
          max={1000}
        />
        <div className="flex gap-2">
          <Button
            block
            onClick={() => {
              setEditing(false);
              onDone(values);
            }}
          >
            {t('training.confirmSet')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              focusTarget.current = 'edit-button';
              setEditing(false);
            }}
          >
            {t('training.cancelEdit')}
          </Button>
        </div>
      </li>
    );
  }

  return (
    <li className="flex items-stretch gap-2">
      <button
        type="button"
        aria-label={t('training.markDone', { number: setNumber })}
        aria-describedby={valuesId}
        data-set-order={order}
        onPointerDown={startPress}
        onPointerUp={endPress}
        onPointerLeave={endPress}
        onPointerCancel={endPress}
        onClick={() => {
          if (longPressed.current) {
            longPressed.current = false;
            return;
          }
          onDone(defaults);
        }}
        className="flex min-h-14 flex-1 items-center justify-between rounded-card border border-border bg-surface-raised px-4 text-left text-text active:bg-primary-soft"
      >
        <span className="font-semibold">{t('training.setLabel', { number: setNumber })}</span>
        <span id={valuesId} className="text-sm text-text-muted tabular-nums">
          {t('training.setValues', { reps: defaults.reps, load: defaults.load })}
        </span>
      </button>
      <button
        ref={editButtonRef}
        type="button"
        aria-label={t('training.editSet', { number: setNumber })}
        onClick={openEditor}
        className="min-h-14 min-w-16 rounded-card border border-border bg-surface-raised px-2 text-sm font-medium text-primary"
      >
        {t('training.edit')}
      </button>
    </li>
  );
}

const EFFORT_MIN = 1;
const EFFORT_MAX = 10;

/** Keyboard pattern of the effort radio group: arrows move and select, Home and End jump. */
export function nextEffort(current: number | null, key: string): number | null {
  const from = current ?? EFFORT_MIN - 1;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return from >= EFFORT_MAX ? EFFORT_MIN : from + 1;
    case 'ArrowLeft':
    case 'ArrowUp':
      return from <= EFFORT_MIN ? EFFORT_MAX : from - 1;
    case 'Home':
      return EFFORT_MIN;
    case 'End':
      return EFFORT_MAX;
    default:
      return null;
  }
}

/** The running workout: exercises with tappable set rows, rest timer, progress, and finish (section 6.1). */
export function SessionScreen({ container, sheet, workout, onFinished }: SessionScreenProps) {
  const store = container.workoutSessionStore;
  const sets = useStore(store, (s) => s.sets);
  const restUntil = useStore(store, (s) => s.restUntil);
  const [finishOpen, setFinishOpen] = useState(false);
  const [effort, setEffort] = useState<number | null>(null);
  const [finishing, setFinishing] = useState(false);

  const ports: WorkoutPorts = useMemo(
    () => ({ http: container.http, workoutSessionStore: store, syncStore: container.syncStore }),
    [container, store],
  );
  const exerciseById = useMemo(
    () => new Map(sheet.exercises.map((e) => [e.id, e])),
    [sheet.exercises],
  );
  const total = workout.items.reduce((sum, item) => sum + item.sets, 0);
  const done = workout.items.reduce(
    (sum, item) =>
      sum + Math.min(item.sets, sets.filter((s) => s.sheetExerciseId === item.id).length),
    0,
  );
  const clearRest = useCallback(() => store.getState().setRestUntil(null), [store]);
  const sectionRef = useRef<HTMLElement>(null);
  /** Order of the set that the user just marked: its button unmounts, so the focus must move. */
  const focusAfter = useRef<number | null>(null);

  // When the marked set leaves the pending list, focus the next pending set, or the finish button.
  useEffect(() => {
    const done = focusAfter.current;
    const section = sectionRef.current;
    if (done === null || !section) return;
    if (section.querySelector(`[data-set-order="${done}"]`)) return;
    focusAfter.current = null;
    const pending = Array.from(section.querySelectorAll<HTMLElement>('[data-set-order]'));
    const next =
      pending.find((el) => Number(el.dataset.setOrder) > done) ??
      pending[0] ??
      section.querySelector<HTMLElement>('[data-finish-workout]');
    next?.focus();
  }, [sets]);

  const markDone = (
    item: WorkoutExercise,
    order: number,
    setNumber: number,
    values: SetDefaults,
  ) => {
    focusAfter.current = order;
    logSet(ports, {
      sheetExerciseId: item.id,
      exerciseId: item.exerciseId,
      setNumber,
      reps: values.reps,
      load: values.load,
    })
      .then(() => {
        const rest = item.restSeconds ?? DEFAULT_REST_SECONDS;
        if (rest > 0) store.getState().setRestUntil(Date.now() + rest * 1000);
      })
      .catch((error: unknown) => {
        focusAfter.current = null;
        container.telemetry.trackError(error, { component: 'SessionScreen.logSet' });
        container.uiStore.getState().pushToast(t('common.unknownError'), 'error');
      });
  };

  const finish = () => {
    if (effort === null) return;
    setFinishing(true);
    finishWorkout(ports, effort)
      .then(() => {
        setFinishOpen(false);
        container.uiStore.getState().pushToast(t('training.finishedToast'), 'success');
        void container.queryClient.invalidateQueries({ queryKey: ['link'] });
        onFinished?.();
      })
      .catch((error: unknown) => {
        container.telemetry.trackError(error, { component: 'SessionScreen.finish' });
        container.uiStore.getState().pushToast(t('common.unknownError'), 'error');
      })
      .finally(() => setFinishing(false));
  };

  return (
    <section
      ref={sectionRef}
      aria-label={t('training.sessionTitle', { workout: workout.name })}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-2">
        <h2 className="text-xl font-bold text-text">
          {t('training.sessionTitle', { workout: workout.name })}
        </h2>
        <div
          role="progressbar"
          aria-label={t('training.progressLabel')}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-valuetext={t('training.progressText', { done, total })}
          className="h-3 w-full overflow-hidden rounded-full bg-surface-sunken"
        >
          <div
            className="h-full bg-primary transition-[width]"
            style={{ width: `${total === 0 ? 0 : Math.round((done / total) * 100)}%` }}
          />
        </div>
        <p className="text-sm text-text-muted">{t('training.progressText', { done, total })}</p>
        <p className="text-xs text-text-muted">{t('training.pendingHint')}</p>
      </div>

      <RestTimer until={restUntil} onFinish={clearRest} onSkip={clearRest} />

      <ol className="flex flex-col gap-4">
        {workout.items.map((item, itemIndex) => {
          const exercise = exerciseById.get(item.exerciseId);
          const logged = sets
            .filter((s) => s.sheetExerciseId === item.id)
            .sort((a, b) => a.setNumber - b.setNumber);
          const defaults = defaultsFor(item, logged);
          return (
            <li
              key={item.id}
              className="flex flex-col gap-3 rounded-card border border-border bg-surface-raised p-4 shadow-card"
            >
              <div>
                <h3 className="text-lg font-semibold text-text">
                  {exercise?.name ?? t('training.exerciseUnknown')}
                </h3>
                <p className="text-sm text-text-muted">
                  {t('training.prescription', { sets: item.sets, reps: item.reps })}
                  {item.load ? ` · ${t('training.prescriptionLoad', { load: item.load })}` : ''}
                  {item.restSeconds !== null
                    ? ` · ${t('training.restPrescription', { seconds: item.restSeconds })}`
                    : ''}
                </p>
                {item.notes && (
                  <p className="text-sm text-text-muted">
                    {t('training.notes', { notes: item.notes })}
                  </p>
                )}
                {exercise && exercise.instructions.length > 0 && (
                  <details className="mt-1 text-sm text-text-muted">
                    <summary className="cursor-pointer font-medium text-primary">
                      {t('training.exerciseInstructions')}
                    </summary>
                    <ol className="list-decimal pl-5">
                      {exercise.instructions.map((step, index) => (
                        <li key={index}>{step}</li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>
              <ol className="flex flex-col gap-2">
                {Array.from({ length: item.sets }, (_, index) => {
                  const setNumber = index + 1;
                  return (
                    <SetRow
                      key={setNumber}
                      order={itemIndex * 1000 + setNumber}
                      setNumber={setNumber}
                      logged={logged.find((s) => s.setNumber === setNumber)}
                      defaults={defaults}
                      onDone={(values) =>
                        markDone(item, itemIndex * 1000 + setNumber, setNumber, values)
                      }
                    />
                  );
                })}
              </ol>
            </li>
          );
        })}
      </ol>

      <Button size="lg" block data-finish-workout onClick={() => setFinishOpen(true)}>
        {t('training.finishWorkout')}
      </Button>

      <Modal
        open={finishOpen}
        title={t('training.finishTitle')}
        onClose={() => setFinishOpen(false)}
        footer={
          <Button
            block
            disabled={effort === null}
            loading={finishing}
            loadingLabel={t('common.loading')}
            onClick={finish}
          >
            {t('training.finishConfirm')}
          </Button>
        }
      >
        <p className="text-sm text-text-muted">{t('training.finishBody')}</p>
        <div
          role="radiogroup"
          aria-label={t('training.finishTitle')}
          className="mt-3 grid grid-cols-5 gap-2"
        >
          {Array.from({ length: EFFORT_MAX }, (_, index) => {
            const value = index + 1;
            const selected = effort === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                data-effort={value}
                // Roving tab index (ARIA radio group): one tab stop, the arrow keys move inside.
                tabIndex={selected || (effort === null && value === 1) ? 0 : -1}
                aria-label={t('training.effortOption', { value })}
                onClick={() => setEffort(value)}
                onKeyDown={(event) => {
                  const next = nextEffort(value, event.key);
                  if (next === null) return;
                  event.preventDefault();
                  setEffort(next);
                  event.currentTarget.parentElement
                    ?.querySelector<HTMLButtonElement>(`[data-effort="${next}"]`)
                    ?.focus();
                }}
                className={
                  selected
                    ? 'min-h-12 rounded-card bg-primary text-lg font-bold text-primary-fg'
                    : 'min-h-12 rounded-card border border-border bg-surface-raised text-lg font-semibold text-text'
                }
              >
                {value}
              </button>
            );
          })}
        </div>
      </Modal>
    </section>
  );
}
