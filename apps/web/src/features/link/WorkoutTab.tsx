import { useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { SessionPage } from '@personallife/contracts';
import type { RecentSession, SheetWithExercises } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { SessionScreen } from './SessionScreen.tsx';
import { useLinkSheet } from './useLinkSheet.ts';
import { resumeSession, startWorkout, type WorkoutPorts } from './workoutActions.ts';

export interface WorkoutTabProps {
  container: Container;
  token: string;
}

interface ChooserProps {
  container: Container;
  sheet: SheetWithExercises;
  nextWorkoutId: string | null;
  openSession: RecentSession | null;
}

function WorkoutChooser({ container, sheet, nextWorkoutId, openSession }: ChooserProps) {
  const store = container.workoutSessionStore;
  const selectedWorkoutId = useStore(store, (s) => s.selectedWorkoutId);
  const [busy, setBusy] = useState(false);
  const ports: WorkoutPorts = useMemo(
    () => ({ http: container.http, workoutSessionStore: store, syncStore: container.syncStore }),
    [container, store],
  );
  const workouts = [...sheet.workouts].sort((a, b) => a.order - b.order);
  const selected = selectedWorkoutId ?? nextWorkoutId ?? workouts[0]?.id ?? null;

  const fail = (error: unknown, component: string) => {
    container.telemetry.trackError(error, { component });
    container.uiStore.getState().pushToast(t('common.unknownError'), 'error');
  };

  const start = () => {
    if (!selected) return;
    setBusy(true);
    startWorkout(ports, { sheetId: sheet.id, workoutId: selected })
      .catch((error: unknown) => fail(error, 'WorkoutTab.start'))
      .finally(() => setBusy(false));
  };

  /** RN22: resume the open session of the server. Offline, the session continues with the local sets only. */
  const resume = async (open: RecentSession) => {
    setBusy(true);
    try {
      let session = null;
      try {
        const page = await container.http.get('/v1/link/history', { schema: SessionPage });
        session = page.items.find((s) => s.id === open.id) ?? null;
      } catch (error) {
        console.warn('[workout] cannot read the open session, resuming without its sets', error);
      }
      const workout = sheet.workouts.find((w) => w.id === open.workoutId);
      const rowOf = (exerciseId: string) =>
        workout?.items.find((i) => i.exerciseId === exerciseId)?.id ?? exerciseId;
      if (session) {
        resumeSession(ports, session, (exerciseId) => rowOf(exerciseId));
      } else {
        store.getState().start({
          sessionId: open.id,
          sheetId: sheet.id,
          workoutId: open.workoutId,
          mode: 'SELF_GUIDED',
          startedAt: Date.parse(open.startedAt),
        });
      }
    } catch (error) {
      fail(error, 'WorkoutTab.resume');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-xl font-bold text-text">{sheet.name}</h2>
        {sheet.goal && (
          <p className="text-sm text-text-muted">{t('training.sheetGoal', { goal: sheet.goal })}</p>
        )}
      </div>

      {openSession && (
        <section
          aria-label={t('training.resumeTitle')}
          className="flex flex-col gap-2 rounded-card border border-border bg-warning p-4 text-warning-fg"
        >
          <p className="font-semibold">{t('training.resumeTitle')}</p>
          <p className="text-sm">
            {t('training.resumeBody', { workout: openSession.workoutName })}
          </p>
          <Button variant="secondary" loading={busy} onClick={() => void resume(openSession)}>
            {t('training.resumeAction')}
          </Button>
        </section>
      )}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium text-text">
          {t('training.chooseWorkout')}
        </legend>
        {workouts.map((workout) => {
          const isNext = workout.id === nextWorkoutId;
          const isSelected = workout.id === selected;
          return (
            <label
              key={workout.id}
              className={
                isSelected
                  ? 'flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-card border-2 border-primary bg-primary-soft px-4 text-primary-soft-fg'
                  : 'flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-card border border-border bg-surface-raised px-4 text-text'
              }
            >
              <span className="flex items-center gap-3">
                <input
                  type="radio"
                  name="workout"
                  value={workout.id}
                  checked={isSelected}
                  onChange={() => store.getState().selectWorkout(workout.id)}
                  className="size-5"
                />
                <span>
                  <span className="block font-semibold">{workout.name}</span>
                  <span className={isSelected ? 'block text-xs' : 'block text-xs text-text-muted'}>
                    {t('training.workoutExercises', { count: workout.items.length })}
                  </span>
                </span>
              </span>
              {isNext && (
                <span className="rounded-full bg-primary px-2 py-1 text-xs font-bold text-primary-fg">
                  {t('training.nextWorkoutBadge')}
                </span>
              )}
            </label>
          );
        })}
      </fieldset>

      <Button size="lg" block loading={busy} disabled={!selected} onClick={start}>
        {t('training.startWorkout')}
      </Button>
    </div>
  );
}

/** Tab "Treino": the workout of the day (RN21), the chooser, and the running session (RN22). */
export function WorkoutTab({ container, token }: WorkoutTabProps) {
  const sheetQuery = useLinkSheet(container, token);
  const store = container.workoutSessionStore;
  const sessionId = useStore(store, (s) => s.sessionId);
  const sessionSheetId = useStore(store, (s) => s.sheetId);
  const sessionWorkoutId = useStore(store, (s) => s.workoutId);
  const data = sheetQuery.data;
  if (!data || !data.sheet) return null;
  const sheet = data.sheet;

  const runningWorkout =
    sessionId && sessionSheetId === sheet.id
      ? sheet.workouts.find((w) => w.id === sessionWorkoutId)
      : undefined;
  if (runningWorkout) {
    return <SessionScreen container={container} sheet={sheet} workout={runningWorkout} />;
  }
  return (
    <WorkoutChooser
      container={container}
      sheet={sheet}
      nextWorkoutId={data.nextWorkoutId}
      openSession={data.openSession}
    />
  );
}
