import type { Exercise } from '@personallife/contracts';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '../../components/Button.tsx';
import { Modal } from '../../components/Modal.tsx';
import { t, tError } from '../../i18n/index.ts';
import { isHttpError } from '../../services/http.ts';
import { useUi } from '../../app/hooks.ts';
import { useDeleteExercise } from './api.ts';
import { ExerciseChips } from './ExerciseList.tsx';
import { equipmentLabel, muscleLabel } from './labels.ts';

export interface ExerciseDetailProps {
  exercise: Exercise | null;
  onClose: () => void;
  canWrite: boolean;
}

/** Drawer with the instructions. Tenant rows get the edit link and the deactivate action. */
export function ExerciseDetail({ exercise, onClose, canWrite }: ExerciseDetailProps) {
  const [confirming, setConfirming] = useState(false);
  const pushToast = useUi((s) => s.pushToast);
  const remove = useDeleteExercise();
  const isTenantRow = exercise !== null && exercise.tenantId !== null;

  const onDelete = async () => {
    if (!exercise) return;
    try {
      await remove.mutateAsync(exercise.id);
      pushToast(t('sheets.exercises.deleted'), 'success');
      setConfirming(false);
      onClose();
    } catch (error) {
      const message = isHttpError(error, 'CONFLICT')
        ? t('sheets.exercises.deleteReferenced')
        : isHttpError(error)
          ? tError(error.code)
          : t('common.networkError');
      pushToast(message, 'error');
    }
  };

  return (
    <Modal
      open={exercise !== null}
      title={exercise?.name ?? ''}
      onClose={onClose}
      footer={
        isTenantRow && canWrite && exercise ? (
          confirming ? (
            <>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                {t('common.cancel')}
              </Button>
              <Button variant="danger" loading={remove.isPending} onClick={() => void onDelete()}>
                {t('sheets.exercises.deleteAction')}
              </Button>
            </>
          ) : (
            <>
              {exercise.active && (
                <Button variant="ghost" onClick={() => setConfirming(true)}>
                  {t('sheets.exercises.deleteAction')}
                </Button>
              )}
              <Link
                to="/exercises/$exerciseId/edit"
                params={{ exerciseId: exercise.id }}
                className="inline-flex min-h-11 items-center justify-center rounded-card bg-primary px-4 font-semibold text-primary-fg"
              >
                {t('sheets.exercises.editAction')}
              </Link>
            </>
          )
        ) : undefined
      }
    >
      {exercise && (
        <div className="flex flex-col gap-4">
          <ExerciseChips exercise={exercise} />
          {confirming && (
            <p role="alert" className="rounded-card bg-warning p-3 text-sm text-warning-fg">
              {t('sheets.exercises.deleteConfirmBody')}
            </p>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="font-medium text-text-muted">{t('sheets.exercises.detailPrimary')}</dt>
            <dd>{exercise.primaryMuscles.map(muscleLabel).join(', ') || '—'}</dd>
            <dt className="font-medium text-text-muted">{t('sheets.exercises.detailSecondary')}</dt>
            <dd>{exercise.secondaryMuscles.map(muscleLabel).join(', ') || '—'}</dd>
            <dt className="font-medium text-text-muted">{t('sheets.exercises.detailEquipment')}</dt>
            <dd>{equipmentLabel(exercise.equipment)}</dd>
          </dl>
          <section aria-labelledby={`instructions-${exercise.id}`}>
            <h3 id={`instructions-${exercise.id}`} className="mb-1 font-semibold">
              {t('sheets.exercises.detailInstructions')}
            </h3>
            {exercise.instructions.length === 0 ? (
              <p className="text-sm text-text-muted">
                {t('sheets.exercises.detailNoInstructions')}
              </p>
            ) : (
              <ol className="list-decimal space-y-1 pl-5 text-sm">
                {exercise.instructions.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            )}
          </section>
          {exercise.mediaUrl && (
            <a
              href={exercise.mediaUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="text-sm font-medium text-primary underline"
            >
              {t('sheets.exercises.detailMedia')}
            </a>
          )}
        </div>
      )}
    </Modal>
  );
}
