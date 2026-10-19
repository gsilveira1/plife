import { useInfiniteQuery } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import {
  Equipment,
  ExerciseCategory,
  ExerciseForce,
  ExerciseLevel,
  ExerciseMechanic,
  MuscleGroup,
  SaveExerciseRequest,
  type Exercise,
  type ExerciseImportResult,
} from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { Input } from '../../components/Input.tsx';
import { Modal } from '../../components/Modal.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t } from '../../i18n/index.ts';
import { getContainer } from '../../services/container.ts';
import { useSubmit } from '../auth/useSubmit.ts';
import { platformMediaApi } from '../exercise-media/api.ts';
import { MediaManager } from '../exercise-media/MediaManager.tsx';
import type { FieldErrors } from '../auth/validation.ts';
import { bodyPartOptions } from '../exercises/labels.ts';
import { adminApi } from './api.ts';
import { Checkbox, FormError, LoadError, Select, TextArea } from './fields.tsx';
import { useFocusFirstInvalid } from '../../components/focus.ts';

const enumOptions = (values: readonly string[]) => values.map((v) => ({ value: v, label: v }));

interface ExerciseDraft {
  name: string;
  category: string;
  level: string;
  force: string;
  mechanic: string;
  equipment: string;
  /** Patch 2: the body part. Empty = none (the request sends null). */
  bodyPart: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string;
  /** Old field of the contract (expand phase, section 15.8). Kept, not shown: the "Mídia" section replaces it. */
  mediaUrl: string;
  active: boolean;
}

function toDraft(exercise: Exercise | null): ExerciseDraft {
  return {
    name: exercise?.name ?? '',
    category: exercise?.category ?? '',
    level: exercise?.level ?? '',
    force: exercise?.force ?? '',
    mechanic: exercise?.mechanic ?? '',
    equipment: exercise?.equipment ?? '',
    bodyPart: exercise?.bodyPart ?? '',
    primaryMuscles: exercise?.primaryMuscles ?? [],
    secondaryMuscles: exercise?.secondaryMuscles ?? [],
    instructions: exercise?.instructions.join('\n') ?? '',
    mediaUrl: exercise?.mediaUrl ?? '',
    active: exercise?.active ?? true,
  };
}

/** Builds the request from the form; pt-BR field errors on failure. */
export function parseExerciseDraft(
  draft: ExerciseDraft,
): { ok: true; data: SaveExerciseRequest } | { ok: false; errors: FieldErrors } {
  const input = {
    name: draft.name,
    category: draft.category || null,
    level: draft.level || null,
    force: draft.force || null,
    mechanic: draft.mechanic || null,
    equipment: draft.equipment || null,
    bodyPart: draft.bodyPart || null,
    primaryMuscles: draft.primaryMuscles,
    secondaryMuscles: draft.secondaryMuscles,
    instructions: draft.instructions
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== ''),
    mediaUrl: draft.mediaUrl.trim() || null,
    active: draft.active,
  };
  const parsed = SaveExerciseRequest.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const errors: FieldErrors = {};
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0] ?? '');
    if (errors[field]) continue;
    errors[field] =
      field === 'name'
        ? t('adminConsole.exerciseNameMin')
        : field === 'mediaUrl'
          ? t('adminConsole.exerciseMediaInvalid')
          : t('form.requiredField');
  }
  return { ok: false, errors };
}

function MuscleSelect({
  label,
  name,
  value,
  onChange,
}: {
  label: string;
  name: string;
  value: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <Select
      name={name}
      label={label}
      options={enumOptions(MuscleGroup.options)}
      multiple
      value={value}
      size={6}
      onChange={(e) => onChange(Array.from(e.target.selectedOptions).map((o) => o.value))}
    />
  );
}

function ExerciseModal({
  exercise,
  onClose,
  onSaved,
}: {
  exercise: Exercise | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const container = getContainer();
  const api = adminApi(container.http);
  const submit = useSubmit(container.telemetry, 'admin.exercise');
  const formRef = useFocusFirstInvalid(submit.fieldErrors);
  const [draft, setDraft] = useState<ExerciseDraft>(() => toDraft(exercise));
  const mediaApi = useMemo(() => platformMediaApi(container.http), [container.http]);
  const patch = (next: Partial<ExerciseDraft>) => setDraft({ ...draft, ...next });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseExerciseDraft(draft);
    if (!parsed.ok) {
      await submit.run(async () => undefined, parsed.errors);
      return;
    }
    const data = parsed.data;
    const ok = await submit.run(async () => {
      if (exercise) await api.updateExercise(exercise.id, data);
      else await api.createExercise(data);
    });
    if (ok) {
      container.uiStore.getState().pushToast(t('adminConsole.exerciseSaved'), 'success');
      onSaved();
      onClose();
    }
  }

  return (
    <Modal
      open
      title={exercise ? t('adminConsole.editExercise') : t('adminConsole.newExercise')}
      onClose={onClose}
    >
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <Input
          name="name"
          label={t('adminConsole.exerciseName')}
          value={draft.name}
          onChange={(e) => patch({ name: e.target.value })}
          required
          error={submit.fieldErrors['name']}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            name="category"
            label={t('adminConsole.exerciseCategory')}
            options={enumOptions(ExerciseCategory.options)}
            emptyLabel={t('adminConsole.noneOption')}
            value={draft.category}
            onChange={(e) => patch({ category: e.target.value })}
          />
          <Select
            name="level"
            label={t('adminConsole.exerciseLevel')}
            options={enumOptions(ExerciseLevel.options)}
            emptyLabel={t('adminConsole.noneOption')}
            value={draft.level}
            onChange={(e) => patch({ level: e.target.value })}
          />
          <Select
            name="force"
            label={t('adminConsole.exerciseForce')}
            options={enumOptions(ExerciseForce.options)}
            emptyLabel={t('adminConsole.noneOption')}
            value={draft.force}
            onChange={(e) => patch({ force: e.target.value })}
          />
          <Select
            name="mechanic"
            label={t('adminConsole.exerciseMechanic')}
            options={enumOptions(ExerciseMechanic.options)}
            emptyLabel={t('adminConsole.noneOption')}
            value={draft.mechanic}
            onChange={(e) => patch({ mechanic: e.target.value })}
          />
          <Select
            name="equipment"
            label={t('adminConsole.exerciseEquipment')}
            options={enumOptions(Equipment.options)}
            emptyLabel={t('adminConsole.noneOption')}
            value={draft.equipment}
            onChange={(e) => patch({ equipment: e.target.value })}
          />
          <Select
            name="bodyPart"
            label={t('adminConsole.exerciseBodyPart')}
            options={bodyPartOptions()}
            emptyLabel={t('adminConsole.noneOption')}
            value={draft.bodyPart}
            onChange={(e) => patch({ bodyPart: e.target.value })}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <MuscleSelect
            name="primaryMuscles"
            label={t('adminConsole.exercisePrimary')}
            value={draft.primaryMuscles}
            onChange={(primaryMuscles) => patch({ primaryMuscles })}
          />
          <MuscleSelect
            name="secondaryMuscles"
            label={t('adminConsole.exerciseSecondary')}
            value={draft.secondaryMuscles}
            onChange={(secondaryMuscles) => patch({ secondaryMuscles })}
          />
        </div>
        <TextArea
          name="instructions"
          label={t('adminConsole.exerciseInstructions')}
          value={draft.instructions}
          onChange={(e) => patch({ instructions: e.target.value })}
          rows={6}
          error={submit.fieldErrors['instructions']}
        />
        <Checkbox
          name="active"
          label={t('adminConsole.exerciseActive')}
          checked={draft.active}
          onChange={(active) => patch({ active })}
        />
        <FormError message={submit.formError} />
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={submit.busy}>
            {t('common.save')}
          </Button>
        </div>
      </form>
      {exercise && (
        <div className="mt-6 border-t border-border pt-4">
          {/* Platform media of the library (section 15.6): the trainer manager with the admin adapter. */}
          <MediaManager
            api={mediaApi}
            exerciseId={exercise.id}
            exerciseName={exercise.name}
            isPlatformExercise
            canWrite
          />
        </div>
      )}
    </Modal>
  );
}

/** Platform exercise library (section 8.3): list, edit, create, and import of the CC0 base. */
export function LibraryPage() {
  const container = getContainer();
  const api = adminApi(container.http);
  const [q, setQ] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [bodyPart, setBodyPart] = useState('');
  const [applied, setApplied] = useState<{
    q?: string;
    includeInactive: string;
    bodyPart?: string;
  }>({
    includeInactive: 'false',
  });
  const [editing, setEditing] = useState<Exercise | null | 'new'>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ExerciseImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const exercises = useInfiniteQuery({
    queryKey: ['admin', 'library', applied],
    queryFn: ({ pageParam }) => api.library({ ...applied, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = exercises.data?.pages.flatMap((p) => p.items) ?? [];
  const refresh = () =>
    void container.queryClient.invalidateQueries({ queryKey: ['admin', 'library'] });

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApplied({
      q: q.trim() || undefined,
      includeInactive: String(includeInactive),
      bodyPart: bodyPart || undefined,
    });
  }

  async function runImport() {
    setImporting(true);
    setImportError(null);
    try {
      const result = await api.importLibrary();
      setImportResult(result);
      refresh();
    } catch (error) {
      container.telemetry.trackError(error, { component: 'admin.library.import' });
      setImportError(t('common.unknownError'));
    } finally {
      setImporting(false);
    }
  }

  return (
    <>
      <PageHeader
        title={t('adminConsole.libraryTitle')}
        actions={
          <>
            <Button variant="secondary" loading={importing} onClick={() => void runImport()}>
              {t('adminConsole.importLibrary')}
            </Button>
            <Button onClick={() => setEditing('new')}>{t('adminConsole.newExercise')}</Button>
          </>
        }
      />
      {importResult && (
        <p
          role="status"
          className="mb-3 rounded-card bg-success-soft p-3 text-sm text-success-soft-fg"
        >
          {t('adminConsole.importDone', {
            imported: importResult.imported,
            rejected: importResult.rejected,
            total: importResult.total,
          })}{' '}
          {t('adminConsole.importUnmapped', {
            count: Object.keys(importResult.unmappedValues).length,
          })}
        </p>
      )}
      <FormError message={importError} />
      <form
        onSubmit={search}
        noValidate
        className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"
      >
        <Input
          name="q"
          type="search"
          label={t('adminConsole.search')}
          placeholder={t('adminConsole.searchPlaceholder')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select
          name="bodyPartFilter"
          label={t('adminConsole.exerciseBodyPart')}
          options={bodyPartOptions()}
          emptyLabel={t('adminConsole.filterBodyPartAny')}
          value={bodyPart}
          onChange={(e) => setBodyPart(e.target.value)}
        />
        <Checkbox
          name="includeInactive"
          label={t('adminConsole.includeInactive')}
          checked={includeInactive}
          onChange={setIncludeInactive}
        />
        <Button type="submit" variant="secondary">
          {t('adminConsole.search')}
        </Button>
      </form>
      <div className="mt-4">
        {exercises.isPending && <Skeleton lines={5} />}
        {exercises.isError && (
          <LoadError
            message={t('adminConsole.loadError')}
            onRetry={() => void exercises.refetch()}
            retryLabel={t('common.retry')}
          />
        )}
        {exercises.data && items.length === 0 && (
          <EmptyState
            title={t('adminConsole.libraryEmpty')}
            body={t('adminConsole.libraryEmptyBody')}
          />
        )}
        {items.length > 0 && (
          <ul className="flex flex-col gap-2">
            {items.map((exercise) => (
              <li
                key={exercise.id}
                className="flex flex-wrap items-center gap-3 rounded-card border border-border bg-surface-raised p-3"
              >
                <div className="flex-1">
                  <div className="font-semibold">
                    {exercise.name}
                    {!exercise.active && (
                      <span className="ml-2 rounded-card bg-surface-sunken px-2 py-0.5 text-xs text-text-muted">
                        {t('adminConsole.exerciseInactive')}
                      </span>
                    )}
                  </div>
                  <div className="text-sm text-text-muted">
                    {[exercise.category, exercise.equipment, ...exercise.primaryMuscles]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
                <Button variant="secondary" onClick={() => setEditing(exercise)}>
                  {t('adminConsole.editExercise')}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {exercises.hasNextPage && (
          <div className="mt-3">
            <Button
              variant="secondary"
              loading={exercises.isFetchingNextPage}
              onClick={() => void exercises.fetchNextPage()}
            >
              {t('adminConsole.loadMore')}
            </Button>
          </div>
        )}
      </div>
      {editing !== null && (
        <ExerciseModal
          exercise={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
    </>
  );
}
