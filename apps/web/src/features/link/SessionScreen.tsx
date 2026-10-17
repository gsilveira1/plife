import { useCallback, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { SheetWithExercises, Workout, WorkoutExercise } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { Modal } from '../../components/Modal.tsx';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import type { LoggedSet } from '../../stores/workoutSessionStore.ts';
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

/** First integer of a prescription such as "8-12" or "até a falha". Null when there is none. */
export function parseRepsPrescription(reps: string): number | null {
  const match = /\d+/.exec(reps);
  return match ? Number(match[0]) : null;
}

/** First number of a load text such as "20kg" or "12,5 kg". Null when there is none. */
export function parseLoadPrescription(load: string | null): number | null {
  if (!load) return null;
  const match = /\d+(?:[.,]\d+)?/.exec(load);
  return match ? Number(match[0].replace(',', '.')) : null;
}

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
  item: WorkoutExercise;
  setNumber: number;
  logged: LoggedSet | undefined;
  defaults: SetDefaults;
  onDone: (values: SetDefaults) => void;
}

function SetRow({ item, setNumber, logged, defaults, onDone }: SetRowProps) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState(defaults);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);

  const startPress = () => {
    longPressed.current = false;
    pressTimer.current = setTimeout(() => {
      longPressed.current = true;
      setValues(defaults);
      setEditing(true);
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
      <li className="flex flex-col gap-3 rounded-card border border-primary bg-surface-raised p-3">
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
          <Button variant="ghost" onClick={() => setEditing(false)}>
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
        <span className="text-sm text-text-muted tabular-nums">
          {t('training.setValues', { reps: defaults.reps, load: defaults.load })}
        </span>
      </button>
      <button
        type="button"
        onClick={() => {
          setValues(defaults);
          setEditing(true);
        }}
        className="min-h-14 min-w-16 rounded-card border border-border bg-surface-raised px-2 text-sm font-medium text-primary"
      >
        {t('training.edit')}
      </button>
      <span className="sr-only">{item.reps}</span>
    </li>
  );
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

  const markDone = (item: WorkoutExercise, setNumber: number, values: SetDefaults) => {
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
        {workout.items.map((item) => {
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
                      item={item}
                      setNumber={setNumber}
                      logged={logged.find((s) => s.setNumber === setNumber)}
                      defaults={defaults}
                      onDone={(values) => markDone(item, setNumber, values)}
                    />
                  );
                })}
              </ol>
            </li>
          );
        })}
      </ol>

      <Button size="lg" block onClick={() => setFinishOpen(true)}>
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
          {Array.from({ length: 10 }, (_, index) => {
            const value = index + 1;
            const selected = effort === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={t('training.effortOption', { value })}
                onClick={() => setEffort(value)}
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
