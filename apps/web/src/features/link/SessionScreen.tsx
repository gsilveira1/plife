import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { SheetWithExercises, Workout, WorkoutExercise } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { Modal } from '../../components/Modal.tsx';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import type { LoggedSet } from '../../stores/workoutSessionStore.ts';
import { cn } from '../../utils/cn.ts';
import { ExerciseMediaThumb } from '../exercise-media/ExerciseMediaThumb.tsx';
import { HowToSheet } from '../exercise-media/HowToSheet.tsx';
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

type SheetExercise = SheetWithExercises['exercises'][number];

type MarkSet = (
  item: WorkoutExercise,
  order: number,
  setNumber: number,
  values: SetDefaults,
) => void;

/** The "Como fazer" sheet opens when the exercise has media or steps (section 15.4). */
function canShowHowTo(exercise: SheetExercise | undefined): exercise is SheetExercise {
  return exercise !== undefined && (exercise.media.length > 0 || exercise.instructions.length > 0);
}

/** The thumbnail left of the name. With media or steps, it is a button that opens "Como fazer". */
function exerciseThumb(
  exercise: SheetExercise | undefined,
  exerciseName: string,
  openHowTo: (() => void) | undefined,
) {
  const thumb = (
    <ExerciseMediaThumb
      media={openHowTo && exercise ? exercise.media : []}
      exerciseName={exerciseName}
      primaryMuscles={exercise?.primaryMuscles}
    />
  );
  if (!openHowTo) return thumb;
  return (
    <button
      type="button"
      onClick={openHowTo}
      aria-label={t('media.openHowTo', { name: exerciseName })}
      className="shrink-0 rounded-card"
    >
      {thumb}
    </button>
  );
}

/** The name, the prescription, the notes, and the "Como fazer" link of one exercise. */
function exerciseSummary(
  item: WorkoutExercise,
  exerciseName: string,
  openHowTo: (() => void) | undefined,
) {
  return (
    <div className="min-w-0 flex-1">
      <h3 className="text-lg font-semibold text-text">{exerciseName}</h3>
      <p className="text-sm text-text-muted">
        {t('training.prescription', { sets: item.sets, reps: item.reps })}
        {item.load ? ` · ${t('training.prescriptionLoad', { load: item.load })}` : ''}
        {item.restSeconds !== null
          ? ` · ${t('training.restPrescription', { seconds: item.restSeconds })}`
          : ''}
      </p>
      {item.notes && (
        <p className="text-sm text-text-muted">{t('training.notes', { notes: item.notes })}</p>
      )}
      {openHowTo && (
        <button
          type="button"
          onClick={openHowTo}
          className="mt-1 min-h-10 text-sm font-medium text-primary underline"
        >
          {t('training.exerciseInstructions')}
          <span className="sr-only">: {exerciseName}</span>
        </button>
      )}
    </div>
  );
}

/**
 * One exercise with its set rows. `itemIndex` is the position of the exercise in the workout: the
 * order of a set is `itemIndex * 1000 + setNumber`.
 */
function exerciseCard(
  item: WorkoutExercise,
  itemIndex: number,
  exerciseById: ReadonlyMap<string, SheetExercise>,
  sets: LoggedSet[],
  onHowTo: (itemId: string) => void,
  onDone: MarkSet,
) {
  const exercise = exerciseById.get(item.exerciseId);
  const exerciseName = exercise?.name ?? t('training.exerciseUnknown');
  const logged = sets
    .filter((s) => s.sheetExerciseId === item.id)
    .sort((a, b) => a.setNumber - b.setNumber);
  const defaults = defaultsFor(item, logged);
  const openHowTo = canShowHowTo(exercise) ? () => onHowTo(item.id) : undefined;
  return (
    <li
      key={item.id}
      className="flex flex-col gap-3 rounded-card border border-border bg-surface-raised p-4 shadow-card"
    >
      <div className="flex items-start gap-3">
        {exerciseThumb(exercise, exerciseName, openHowTo)}
        {exerciseSummary(item, exerciseName, openHowTo)}
      </div>
      <ol className="flex flex-col gap-2">
        {Array.from({ length: item.sets }, (_, index) => {
          const setNumber = index + 1;
          const order = itemIndex * 1000 + setNumber;
          return (
            <SetRow
              key={setNumber}
              order={order}
              setNumber={setNumber}
              logged={logged.find((s) => s.setNumber === setNumber)}
              defaults={defaults}
              onDone={(values) => onDone(item, order, setNumber, values)}
            />
          );
        })}
      </ol>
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

/** The perceived effort (1 to 10) as an ARIA radio group with a roving tab index (a render function). */
function effortPicker(effort: number | null, onChange: (value: number) => void) {
  return (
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
            onClick={() => onChange(value)}
            onKeyDown={(event) => {
              const next = nextEffort(value, event.key);
              if (next === null) return;
              event.preventDefault();
              onChange(next);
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
  );
}

interface FinishWorkoutProps {
  container: Container;
  ports: WorkoutPorts;
  onFinished: (() => void) | undefined;
}

/** The finish button and the dialog that asks for the effort (section 6.1). */
function FinishWorkout({ container, ports, onFinished }: FinishWorkoutProps) {
  const [finishOpen, setFinishOpen] = useState(false);
  const [effort, setEffort] = useState<number | null>(null);
  const [finishing, setFinishing] = useState(false);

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
    <>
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
        {effortPicker(effort, setEffort)}
      </Modal>
    </>
  );
}

/**
 * The title, the progress bar, and the hints of the running workout (a render function, no hooks).
 * `done` counts the marked sets, at most the prescribed sets of each exercise.
 */
function sessionProgress(title: string, workout: Workout, sets: LoggedSet[]) {
  const total = workout.items.reduce((sum, item) => sum + item.sets, 0);
  const done = workout.items.reduce(
    (sum, item) =>
      sum + Math.min(item.sets, sets.filter((s) => s.sheetExerciseId === item.id).length),
    0,
  );
  const progressText = t('training.progressText', { done, total });
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-xl font-bold text-text">{title}</h2>
      <div
        role="progressbar"
        aria-label={t('training.progressLabel')}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={progressText}
        className="h-3 w-full overflow-hidden rounded-full bg-surface-sunken"
      >
        <div
          className="h-full bg-primary transition-[width]"
          style={{ width: `${total === 0 ? 0 : Math.round((done / total) * 100)}%` }}
        />
      </div>
      <p className="text-sm text-text-muted">{progressText}</p>
      <p className="text-xs text-text-muted">{t('training.pendingHint')}</p>
    </div>
  );
}

/**
 * Marks a set, starts the rest timer, and moves the focus: the button of the marked set unmounts, so
 * the focus goes to the next pending set, or to the finish button.
 */
function useMarkSet(container: Container, ports: WorkoutPorts, sets: LoggedSet[]) {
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
        if (rest > 0) ports.workoutSessionStore.getState().setRestUntil(Date.now() + rest * 1000);
      })
      .catch((error: unknown) => {
        focusAfter.current = null;
        container.telemetry.trackError(error, { component: 'SessionScreen.logSet' });
        container.uiStore.getState().pushToast(t('common.unknownError'), 'error');
      });
  };
  return [sectionRef, markDone] as const;
}

/** The running workout: exercises with tappable set rows, rest timer, progress, and finish (section 6.1). */
export function SessionScreen({ container, sheet, workout, onFinished }: SessionScreenProps) {
  const store = container.workoutSessionStore;
  const sets = useStore(store, (s) => s.sets);
  const restUntil = useStore(store, (s) => s.restUntil);
  /** The row (`WorkoutExercise.id`) of the open "Como fazer" sheet (section 15.4). */
  const [howToItemId, setHowToItemId] = useState<string | null>(null);

  const ports: WorkoutPorts = useMemo(
    () => ({ http: container.http, workoutSessionStore: store, syncStore: container.syncStore }),
    [container, store],
  );
  const exerciseById = useMemo(
    () => new Map(sheet.exercises.map((e) => [e.id, e])),
    [sheet.exercises],
  );
  const clearRest = useCallback(() => store.getState().setRestUntil(null), [store]);
  const [sectionRef, markDone] = useMarkSet(container, ports, sets);

  const howToItem = workout.items.find((item) => item.id === howToItemId) ?? null;
  const howToExercise = howToItem ? (exerciseById.get(howToItem.exerciseId) ?? null) : null;
  const closeHowTo = useCallback(() => setHowToItemId(null), []);
  const title = t('training.sessionTitle', { workout: workout.name });

  return (
    <section
      ref={sectionRef}
      aria-label={title}
      // With the sheet open, the end of the list can scroll above the sheet (the sets stay usable).
      className={cn('flex flex-col gap-4', howToExercise && 'pb-[60dvh]')}
    >
      {sessionProgress(title, workout, sets)}
      {/* Sticky: the rest timer stays visible while the "Como fazer" sheet is open. */}
      <div className="sticky top-0 z-30">
        <RestTimer until={restUntil} onFinish={clearRest} onSkip={clearRest} />
      </div>
      <ol className="flex flex-col gap-4">
        {workout.items.map((item, itemIndex) =>
          exerciseCard(item, itemIndex, exerciseById, sets, setHowToItemId, markDone),
        )}
      </ol>
      <HowToSheet exercise={howToExercise} notes={howToItem?.notes} onClose={closeHowTo} />
      <FinishWorkout container={container} ports={ports} onFinished={onFinished} />
    </section>
  );
}
