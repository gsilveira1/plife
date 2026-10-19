import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { PostureAssessment, SkinfoldAssessment } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { Modal } from '../../components/Modal.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { assessmentKeys, deleteAssessment, fetchAssessment } from './api.ts';
import { formatDate, formatNumber } from './format.ts';
import { FOLD_KEYS, GIRTH_KEYS, SkinfoldResults } from './SkinfoldForm.tsx';

export interface AssessmentDetailPageProps {
  container: Container;
  assessmentId: string;
  onBack: (clientId: string | null) => void;
  onDeleted: (clientId: string) => void;
}

function Measures({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; value: number | undefined }[];
}) {
  const present = rows.filter((row) => row.value !== undefined);
  if (present.length === 0) return null;
  return (
    <section className="rounded-card border border-border bg-surface-raised p-4">
      <h2 className="text-lg font-semibold text-text">{title}</h2>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm md:grid-cols-4">
        {present.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-text-muted">{row.label}</dt>
            <dd className="font-medium text-text">{formatNumber(row.value!)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function SkinfoldDetail({ assessment }: { assessment: SkinfoldAssessment }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">
        {t('assessments.skinfold.sexLabel', {
          sex: t(`assessments.skinfold.sex.${assessment.sex}`),
        })}{' '}
        · {t('assessments.skinfold.ageYears')}: {assessment.ageYears} ·{' '}
        {t('assessments.skinfold.heightCm')}: {formatNumber(assessment.heightCm)} ·{' '}
        {t('assessments.skinfold.weightKg')}: {formatNumber(assessment.weightKg)}
      </p>
      <SkinfoldResults result={assessment.result} title={t('assessments.skinfold.results')} />
      <Measures
        title={t('assessments.skinfold.folds')}
        rows={FOLD_KEYS.map((key) => ({
          label: t(`assessments.skinfold.fold.${key}`),
          value: assessment.folds[key],
        }))}
      />
      <Measures
        title={t('assessments.skinfold.girths')}
        rows={GIRTH_KEYS.map((key) => ({
          label: t(`assessments.skinfold.girth.${key}`),
          value: assessment.girths[key],
        }))}
      />
    </div>
  );
}

export function PostureDetail({ assessment }: { assessment: PostureAssessment }) {
  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-card border border-border bg-surface-raised p-4">
        <h2 className="text-lg font-semibold text-text">
          {t('assessments.posture.findingsTitle')}
        </h2>
        {assessment.findings.length === 0 && (
          <p className="text-sm text-text-muted">{t('assessments.posture.noFindings')}</p>
        )}
        <ul className="mt-2 flex flex-col gap-2 text-sm">
          {assessment.findings.map((finding) => (
            <li key={`${finding.view}-${finding.deviation}`} className="flex flex-col">
              <span className="font-medium text-text">
                {t(`assessments.posture.view.${finding.view}`)}:{' '}
                {t(`assessments.posture.deviation.${finding.deviation}`)} (
                {t(`assessments.posture.severityValue.${finding.severity}`)})
              </span>
              {finding.note && <span className="text-text-muted">{finding.note}</span>}
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-card border border-border bg-surface-raised p-4">
        <h2 className="text-lg font-semibold text-text">{t('assessments.posture.photosTitle')}</h2>
        {assessment.photosUnavailable ? (
          <p className="text-sm text-text-muted">{t('assessments.posture.photosUnavailable')}</p>
        ) : (
          assessment.photos.length === 0 && (
            <p className="text-sm text-text-muted">{t('assessments.posture.noPhotos')}</p>
          )
        )}
        <ul className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
          {assessment.photos.map((photo, index) => (
            <li key={photo.key}>
              <img
                src={photo.url}
                alt={`${t('assessments.posture.photosTitle')} ${index + 1}`}
                className="aspect-[3/4] w-full rounded-card object-cover"
                loading="lazy"
              />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** Detail of one assessment: results and girths for skinfold, findings and photos for posture. */
export function AssessmentDetailPage({
  container,
  assessmentId,
  onBack,
  onDeleted,
}: AssessmentDetailPageProps) {
  const [confirming, setConfirming] = useState(false);
  const query = useQuery({
    queryKey: assessmentKeys.one(assessmentId),
    queryFn: () => fetchAssessment(container.http, assessmentId),
  });
  const removal = useMutation({
    mutationFn: () => deleteAssessment(container.http, assessmentId),
    onSuccess: async () => {
      const clientId = query.data?.clientId;
      await container.queryClient.invalidateQueries({ queryKey: ['assessments'] });
      container.uiStore.getState().pushToast(t('assessments.deleted'), 'success');
      if (clientId) onDeleted(clientId);
    },
    onError: (error) => {
      container.telemetry.trackError(error, { component: 'AssessmentDetailPage.delete' });
      container.uiStore
        .getState()
        .pushToast(isHttpError(error) ? tError(error.code) : t('common.networkError'), 'error');
    },
  });
  const assessment = query.data;
  const typeLabel = assessment
    ? assessment.type === 'SKINFOLD'
      ? t('assessments.typeSkinfold')
      : t('assessments.typePosture')
    : t('assessments.detailTitle');

  return (
    <>
      <PageHeader
        title={typeLabel}
        subtitle={assessment ? formatDate(assessment.performedAt) : undefined}
        leading={
          <Button variant="ghost" onClick={() => onBack(assessment?.clientId ?? null)}>
            {t('assessments.backToList')}
          </Button>
        }
        actions={
          assessment && (
            <Button variant="danger" onClick={() => setConfirming(true)}>
              {t('assessments.deleteAction')}
            </Button>
          )
        }
      />
      {query.isPending && <Skeleton lines={5} />}
      {query.isError && (
        <p role="alert" className="text-sm text-danger">
          {isHttpError(query.error) ? tError(query.error.code) : t('common.networkError')}
        </p>
      )}
      {assessment?.type === 'SKINFOLD' && <SkinfoldDetail assessment={assessment} />}
      {assessment?.type === 'POSTURE' && <PostureDetail assessment={assessment} />}
      {assessment?.notes && (
        <p className="mt-4 text-sm text-text">
          <span className="font-medium">{t('assessments.notes')}: </span>
          {assessment.notes}
        </p>
      )}
      <Modal
        open={confirming}
        title={t('assessments.deleteAction')}
        onClose={() => setConfirming(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={removal.isPending}
              onClick={() => {
                setConfirming(false);
                removal.mutate();
              }}
            >
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        <p>{t('assessments.deleteConfirm')}</p>
      </Modal>
    </>
  );
}
