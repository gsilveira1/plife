import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import type { SheetWithExercises, Workout } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Input } from '../../components/Input.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { activeSheetQueryKey, dashboardQueryKey, fetchActiveSheet, recordSession } from './api.ts';
import { sessionsPath } from './paths.ts';
import {
  buildPayload,
  createIdAssigner,
  initialDraft,
  initialSets,
  type RecordDraft,
  type RecordErrors,
  type SetDraft,
} from './recordSessionForm.ts';
import { useReportError } from './useReportError.ts';
import { useFocusFirstInvalid } from '../../components/focus.ts';

const EFFORT_VALUES = Array.from({ length: 10 }, (_, i) => String(i + 1));

export interface RecordSessionPageProps {
  container: Container;
  clientId: string;
  now?: () => number;
  uuid?: () => string;
}

/** `/clients/$clientId/sessions/new`: the trainer records an in-person session (RN25). */
export function RecordSessionPage({ container, clientId, now, uuid }: RecordSessionPageProps) {
  const sheet = useQuery({
    queryKey: activeSheetQueryKey(clientId),
    queryFn: () => fetchActiveSheet(container.http, clientId),
  });
  useReportError(container, sheet.error, 'RecordSessionPage.sheet');

  return (
    <>
      <PageHeader
        title={t('training.recordTitle')}
        leading={
          <Link
            to={sessionsPath(clientId)}
            className="inline-flex min-h-11 items-center text-sm text-primary underline"
          >
            {t('training.backToSessions')}
          </Link>
        }
      />
      {sheet.isPending && <Skeleton lines={6} />}
      {sheet.isError && (
        <EmptyState
          title={isHttpError(sheet.error) ? tError(sheet.error.code) : t('common.networkError')}
          action={
            <Button variant="secondary" onClick={() => void sheet.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      )}
      {sheet.isSuccess && sheet.data === null && <EmptyState title={t('training.recordNoSheet')} />}
      {sheet.isSuccess && sheet.data !== null && (
        <RecordSessionForm
          container={container}
          clientId={clientId}
          sheet={sheet.data}
          now={now ?? Date.now}
          uuid={uuid}
        />
      )}
    </>
  );
}

interface RecordSessionFormProps {
  container: Container;
  clientId: string;
  sheet: SheetWithExercises;
  now: () => number;
  uuid: (() => string) | undefined;
}

function fieldError(errors: RecordErrors, field: keyof RecordErrors): string | undefined {
  const error = errors[field];
  if (!error) return undefined;
  if (field === 'durationMinutes') return t('training.recordDurationInvalid');
  if (field === 'startedAtLocal') return t('training.recordStartedAtInvalid');
  if (field === 'workoutId') return t('training.recordNoWorkout');
  return t('training.recordSetsRequired');
}

function RecordSessionForm({ container, clientId, sheet, now, uuid }: RecordSessionFormProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const formId = useId();
  const workouts = useMemo(
    () => [...sheet.workouts].sort((a, b) => a.order - b.order),
    [sheet.workouts],
  );
  const [draft, setDraft] = useState<RecordDraft>(() => initialDraft(workouts[0], now()));
  const [errors, setErrors] = useState<RecordErrors>({});
  const formRef = useFocusFirstInvalid(errors);
  const assignIds = useRef(createIdAssigner(uuid));
  const workout = workouts.find((w) => w.id === draft.workoutId);
  const exerciseName = (exerciseId: string) =>
    sheet.exercises.find((e) => e.id === exerciseId)?.name ?? t('training.exerciseUnknown');

  const save = useMutation({
    mutationFn: (body: Parameters<typeof recordSession>[2]) =>
      recordSession(container.http, clientId, body),
    onSuccess: async () => {
      container.telemetry.trackEvent('training.session.recorded', { recorder: 'trainer' });
      container.uiStore.getState().pushToast(t('training.recordSaved'), 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['clients', clientId, 'sessions'] }),
        queryClient.invalidateQueries({ queryKey: dashboardQueryKey }),
      ]);
      await navigate({ to: sessionsPath(clientId) });
    },
    onError: (error) => {
      const message = isHttpError(error) ? tError(error.code) : t('common.networkError');
      container.uiStore.getState().pushToast(message, 'error');
      if (!isHttpError(error) || error.status >= 500)
        container.telemetry.trackError(error, { component: 'RecordSessionPage.save' });
    },
  });

  const update = (patch: Partial<RecordDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const updateSet = (itemId: string, index: number, patch: Partial<SetDraft>) =>
    setDraft((d) => ({
      ...d,
      sets: {
        ...d.sets,
        [itemId]: (d.sets[itemId] ?? []).map((row, i) =>
          i === index ? { ...row, ...patch } : row,
        ),
      },
    }));
  const chooseWorkout = (next: Workout | undefined) =>
    update({ workoutId: next?.id ?? '', sets: initialSets(next) });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = buildPayload(sheet.id, workout, draft);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    save.mutate(assignIds.current(result.payload));
  };

  return (
    <form
      ref={formRef}
      noValidate
      aria-labelledby={`${formId}-title`}
      onSubmit={submit}
      className="flex flex-col gap-5"
    >
      <h2 id={`${formId}-title`} className="sr-only">
        {t('training.recordTitle')}
      </h2>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-text">
          {t('training.recordWorkout')}
        </legend>
        <div className="flex flex-wrap gap-2">
          {workouts.map((w) => (
            <label
              key={w.id}
              className="flex min-h-11 items-center gap-2 rounded-card border border-border bg-surface-raised px-3"
            >
              <input
                type="radio"
                name={`${formId}-workout`}
                value={w.id}
                checked={draft.workoutId === w.id}
                onChange={() => chooseWorkout(w)}
              />
              <span className="text-text">{w.name}</span>
            </label>
          ))}
        </div>
        {errors.workoutId && (
          <p role="alert" className="text-sm text-danger">
            {fieldError(errors, 'workoutId')}
          </p>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-text">{t('training.recordMode')}</legend>
        <div className="flex flex-wrap gap-2">
          {(['IN_PERSON', 'SELF_GUIDED'] as const).map((mode) => (
            <label
              key={mode}
              className="flex min-h-11 items-center gap-2 rounded-card border border-border bg-surface-raised px-3"
            >
              <input
                type="radio"
                name={`${formId}-mode`}
                value={mode}
                checked={draft.mode === mode}
                onChange={() => update({ mode })}
              />
              <span className="text-text">
                {mode === 'IN_PERSON' ? t('training.modeInPerson') : t('training.modeSelfGuided')}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input
          label={t('training.recordStartedAt')}
          type="datetime-local"
          required
          value={draft.startedAtLocal}
          error={fieldError(errors, 'startedAtLocal')}
          onChange={(event) => update({ startedAtLocal: event.target.value })}
        />
        <Input
          label={t('training.recordDuration')}
          type="number"
          inputMode="numeric"
          min={1}
          max={600}
          required
          value={draft.durationMinutes}
          error={fieldError(errors, 'durationMinutes')}
          onChange={(event) => update({ durationMinutes: event.target.value })}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor={`${formId}-effort`} className="text-sm font-medium text-text">
            {t('training.recordEffort')}
          </label>
          <select
            id={`${formId}-effort`}
            value={draft.effort}
            onChange={(event) => update({ effort: event.target.value })}
            className="min-h-12 rounded-card border border-border-strong bg-surface-raised px-3 text-text"
          >
            <option value="">{t('training.recordEffortNone')}</option>
            {EFFORT_VALUES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
      </div>

      <section aria-labelledby={`${formId}-sets`} className="flex flex-col gap-3">
        <h3 id={`${formId}-sets`} className="text-lg font-bold text-text">
          {t('training.recordSets')}
        </h3>
        {errors.sets && (
          <p role="alert" className="text-sm text-danger">
            {fieldError(errors, 'sets')}
          </p>
        )}
        {[...(workout?.items ?? [])]
          .sort((a, b) => a.order - b.order)
          .map((item) => (
            <fieldset
              key={item.id}
              className="flex flex-col gap-2 rounded-card border border-border bg-surface-raised p-3"
            >
              <legend className="px-1 font-semibold text-text">
                {exerciseName(item.exerciseId)}
              </legend>
              <p className="text-sm text-text-muted">
                {t('training.prescription', { sets: item.sets, reps: item.reps })}
                {item.load ? ` · ${t('training.prescriptionLoad', { load: item.load })}` : ''}
              </p>
              {(draft.sets[item.id] ?? []).map((row, index) => {
                const number = index + 1;
                const invalid = errors[`set:${item.id}:${index}`] !== undefined;
                return (
                  <div key={index} className="grid grid-cols-[auto_1fr_1fr] items-end gap-2">
                    <label className="flex min-h-12 items-center gap-2 text-sm text-text">
                      <input
                        type="checkbox"
                        checked={row.done}
                        onChange={(event) =>
                          updateSet(item.id, index, { done: event.target.checked })
                        }
                      />
                      {t('training.recordSetDone', { number })}
                    </label>
                    <Input
                      label={t('training.recordSetReps', { number })}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={1000}
                      disabled={!row.done}
                      value={row.reps}
                      error={invalid ? t('training.recordSetInvalid') : undefined}
                      onChange={(event) => updateSet(item.id, index, { reps: event.target.value })}
                    />
                    <Input
                      label={t('training.recordSetLoad', { number })}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={1000}
                      step="0.5"
                      disabled={!row.done}
                      value={row.load}
                      onChange={(event) => updateSet(item.id, index, { load: event.target.value })}
                    />
                  </div>
                );
              })}
            </fieldset>
          ))}
      </section>

      <Button
        type="submit"
        size="lg"
        block
        loading={save.isPending}
        loadingLabel={t('training.recordSaving')}
      >
        {t('training.recordSave')}
      </Button>
    </form>
  );
}
