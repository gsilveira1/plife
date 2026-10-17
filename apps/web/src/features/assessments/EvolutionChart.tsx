import type { SkinfoldEvolutionPoint } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';
import { formatDate, formatNumber } from './format.ts';

export interface EvolutionChartProps {
  points: SkinfoldEvolutionPoint[];
  /** Pixel width of the drawing. The SVG scales to the container. */
  width?: number;
  height?: number;
}

interface Series {
  key: 'fatPct' | 'weightKg';
  label: string;
  className: string;
  /** Line pattern and marker shape. The series differ by shape too, not only by color (WCAG 1.4.1). */
  dash: string | undefined;
  marker: 'circle' | 'square';
  values: number[];
}

const PAD = { top: 16, right: 16, bottom: 36, left: 44 };

function scale(values: number[], from: number, to: number): (value: number) => number {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return (value) => from + ((value - min) / span) * (to - from);
}

/**
 * Dependency-free SVG line chart of the fat percentage and the weight over time (RN35).
 * Each series has its own vertical scale; the table below the drawing carries the exact values
 * for screen readers and for a precise reading.
 */
export function EvolutionChart({ points, width = 640, height = 240 }: EvolutionChartProps) {
  if (points.length < 2) {
    return <p className="text-sm text-text-muted">{t('assessments.evolutionEmpty')}</p>;
  }
  const series: Series[] = [
    {
      key: 'fatPct',
      label: t('assessments.evolutionFat'),
      className: 'stroke-primary fill-primary',
      dash: undefined,
      marker: 'circle',
      values: points.map((p) => p.fatPct),
    },
    {
      key: 'weightKg',
      label: t('assessments.evolutionWeight'),
      className: 'stroke-success fill-success',
      dash: '6 4',
      marker: 'square',
      values: points.map((p) => p.weightKg),
    },
  ];
  const x = scale(
    points.map((p) => new Date(p.performedAt).getTime()),
    PAD.left,
    width - PAD.right,
  );
  const xs = points.map((p) => x(new Date(p.performedAt).getTime()));

  return (
    <figure className="flex flex-col gap-3">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={t('assessments.evolutionChartLabel')}
        className="w-full"
        data-testid="evolution-chart"
      >
        <line
          x1={PAD.left}
          x2={width - PAD.right}
          y1={height - PAD.bottom}
          y2={height - PAD.bottom}
          className="stroke-border"
        />
        {series.map((s) => {
          const y = scale(s.values, height - PAD.bottom, PAD.top);
          const path = s.values
            .map((v, i) => `${i === 0 ? 'M' : 'L'}${xs[i]!.toFixed(1)},${y(v).toFixed(1)}`)
            .join(' ');
          return (
            <g key={s.key} data-series={s.key} className={s.className}>
              <path d={path} fill="none" strokeWidth={2} strokeDasharray={s.dash} />
              {s.values.map((v, i) => {
                const title = (
                  <title>{`${s.label}: ${formatNumber(v)} (${formatDate(points[i]!.performedAt)})`}</title>
                );
                return s.marker === 'circle' ? (
                  <circle
                    key={points[i]!.assessmentId}
                    cx={xs[i]}
                    cy={y(v)}
                    r={4}
                    data-point={s.key}
                  >
                    {title}
                  </circle>
                ) : (
                  <rect
                    key={points[i]!.assessmentId}
                    x={xs[i]! - 4}
                    y={y(v) - 4}
                    width={8}
                    height={8}
                    data-point={s.key}
                  >
                    {title}
                  </rect>
                );
              })}
            </g>
          );
        })}
        {points.map((p, i) => (
          <text
            key={p.assessmentId}
            x={xs[i]}
            y={height - PAD.bottom + 18}
            textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}
            className="fill-text-muted text-[11px]"
          >
            {formatDate(p.performedAt)}
          </text>
        ))}
      </svg>
      <ul className="flex flex-wrap gap-4 text-sm" aria-hidden="true">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <svg viewBox="0 0 24 12" className={`h-3 w-6 ${s.className}`} data-legend={s.key}>
              <line x1={0} x2={24} y1={6} y2={6} strokeWidth={2} strokeDasharray={s.dash} />
              {s.marker === 'circle' ? (
                <circle cx={12} cy={6} r={3.5} />
              ) : (
                <rect x={8.5} y={2.5} width={7} height={7} />
              )}
            </svg>
            {s.label}
          </li>
        ))}
      </ul>
      <table className="w-full text-sm">
        <caption className="sr-only">{t('assessments.evolutionTableCaption')}</caption>
        <thead>
          <tr className="text-left text-text-muted">
            <th scope="col" className="py-1 pr-2 font-medium">
              {t('assessments.performedAt')}
            </th>
            <th scope="col" className="py-1 pr-2 font-medium">
              {t('assessments.evolutionFat')}
            </th>
            <th scope="col" className="py-1 font-medium">
              {t('assessments.evolutionWeight')}
            </th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.assessmentId} className="border-t border-border">
              <td className="py-1 pr-2">{formatDate(p.performedAt)}</td>
              <td className="py-1 pr-2">{formatNumber(p.fatPct)}</td>
              <td className="py-1">{formatNumber(p.weightKg)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
