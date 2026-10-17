import { useId } from 'react';
import { t } from '../../i18n/index.ts';

export interface StepperProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  max?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Numeric input with large +/- buttons for one-hand use (section 2, "Uso móvel"). */
export function Stepper({ label, value, onChange, step = 1, min = 0, max = 1000 }: StepperProps) {
  const id = useId();
  const decimals = (String(step).split('.')[1] ?? '').length;
  const update = (next: number) => onChange(Number(clamp(next, min, max).toFixed(decimals)));
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      <div className="flex items-stretch gap-2">
        <button
          type="button"
          aria-label={t('training.decrease', { label })}
          onClick={() => update(value - step)}
          className="min-h-12 min-w-12 rounded-card border border-border-strong bg-surface-raised text-xl font-bold text-text"
        >
          −
        </button>
        <input
          id={id}
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          max={max}
          value={value}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (Number.isFinite(next)) update(next);
          }}
          className="min-h-12 w-full rounded-card border border-border-strong bg-surface-raised text-center text-lg font-semibold text-text"
        />
        <button
          type="button"
          aria-label={t('training.increase', { label })}
          onClick={() => update(value + step)}
          className="min-h-12 min-w-12 rounded-card border border-border-strong bg-surface-raised text-xl font-bold text-text"
        >
          +
        </button>
      </div>
    </div>
  );
}
