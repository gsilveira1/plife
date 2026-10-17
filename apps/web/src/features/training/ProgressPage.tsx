import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useId, useState } from 'react';
import type { ProgressPoint } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { activeSheetQueryKey, fetchActiveSheet, fetchProgress, progressQueryKey } from './api.ts';
import { sessionsPath } from './paths.ts';
import { useReportError } from './useReportError.ts';

const dayFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' });
const CHART_WIDTH = 320;
const CHART_HEIGHT = 120;
const CHART_PAD = 8;

/** SVG points of a series, scaled to the chart box. A single point sits in the middle. */
export function chartPoints(values: number[]): string {
  if (values.length === 0) return '';
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const step = values.length > 1 ? (CHART_WIDTH - 2 * CHART_PAD) / (values.length - 1) : 0;
  return values
    .map((value, i) => {
      const x = values.length > 1 ? CHART_PAD + i * step : CHART_WIDTH / 2;
      const y = CHART_HEIGHT - CHART_PAD - ((value - min) / span) * (CHART_HEIGHT - 2 * CHART_PAD);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function LoadChart({ points }: { points: ProgressPoint[] }) {
  const loads = points.map((p) => p.maxLoadKg ?? 0);
  return (
    <svg
      role="img"
      aria-label={t('training.chartLabel', { series: t('training.progressMaxLoad') })}
      viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
      className="h-32 w-full text-primary"
    >
      <polyline
        points={chartPoints(loads)}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface ProgressPageProps {
  container: Container;
  clientId: string;
}

/** `/clients/$clientId/progress`: best load and volume of one exercise for each finished session. */
export function ProgressPage({ container, clientId }: ProgressPageProps) {
  const selectId = useId();
  const [exerciseId, setExerciseId] = useState('');
  const sheet = useQuery({
    queryKey: activeSheetQueryKey(clientId),
    queryFn: () => fetchActiveSheet(container.http, clientId),
  });
  useReportError(container, sheet.error, 'ProgressPage.sheet');
  const progress = useQuery({
    queryKey: progressQueryKey(clientId, exerciseId),
    queryFn: () => fetchProgress(container.http, clientId, exerciseId),
    enabled: exerciseId !== '',
  });
  useReportError(container, progress.error, 'ProgressPage.progress');
  const exercises = sheet.data?.exercises ?? [];

  return (
    <>
      <PageHeader
        title={t('training.progressTitle')}
        subtitle={t('training.progressSubtitle')}
        leading={
          <Link
            to={sessionsPath(clientId)}
            className="inline-flex min-h-11 items-center text-sm text-primary underline"
          >
            {t('training.backToSessions')}
          </Link>
        }
      />
      {sheet.isPending && <Skeleton lines={2} />}
      {sheet.isError && (
        <EmptyState
          title={isHttpError(sheet.error) ? tError(sheet.error.code) : t('common.networkError')}
        />
      )}
      {sheet.isSuccess && sheet.data === null && <EmptyState title={t('training.recordNoSheet')} />}
      {exercises.length > 0 && (
        <div className="mb-4 flex flex-col gap-1">
          <label htmlFor={selectId} className="text-sm font-medium text-text">
            {t('training.progressExercise')}
          </label>
          <select
            id={selectId}
            value={exerciseId}
            onChange={(event) => setExerciseId(event.target.value)}
            className="min-h-12 rounded-card border border-border-strong bg-surface-raised px-3 text-text"
          >
            <option value="">{t('training.progressChooseExercise')}</option>
            {exercises.map((exercise) => (
              <option key={exercise.id} value={exercise.id}>
                {exercise.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {exerciseId !== '' && progress.isPending && <Skeleton lines={3} />}
      {progress.isError && (
        <EmptyState
          title={
            isHttpError(progress.error) ? tError(progress.error.code) : t('common.networkError')
          }
          action={
            <Button variant="secondary" onClick={() => void progress.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      )}
      {progress.data && progress.data.points.length === 0 && (
        <EmptyState title={t('training.progressEmpty')} />
      )}
      {progress.data && progress.data.points.length > 0 && (
        <div className="flex flex-col gap-4">
          <LoadChart points={progress.data.points} />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-text">
              <caption className="sr-only">{t('training.chartTable')}</caption>
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className="py-2 pr-3">
                    {t('training.progressDate')}
                  </th>
                  <th scope="col" className="py-2 pr-3">
                    {t('training.progressMaxLoad')}
                  </th>
                  <th scope="col" className="py-2 pr-3">
                    {t('training.progressVolume')}
                  </th>
                  <th scope="col" className="py-2 pr-3">
                    {t('training.progressTotalReps')}
                  </th>
                  <th scope="col" className="py-2">
                    {t('training.progressSets')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {progress.data.points.map((point) => (
                  <tr key={point.sessionId} className="border-b border-border">
                    <td className="py-2 pr-3">{dayFormat.format(new Date(point.date))}</td>
                    <td className="py-2 pr-3">{point.maxLoadKg ?? '—'}</td>
                    <td className="py-2 pr-3">{point.totalVolumeKg}</td>
                    <td className="py-2 pr-3">{point.totalReps}</td>
                    <td className="py-2">{point.sets}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
