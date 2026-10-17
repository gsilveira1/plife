import { useId } from 'react';
import type { AnswerValue, Question } from '@personallife/contracts';
import { cn } from '../../../utils/cn.ts';
import { t } from '../../../i18n/index.ts';

export interface QuestionFieldProps {
  question: Question;
  value: AnswerValue | null | undefined;
  onChange: (value: AnswerValue | null) => void;
  error?: string | undefined;
}

const OPTION_CLASS =
  'flex min-h-14 cursor-pointer items-center gap-3 rounded-card border bg-surface-raised px-4 text-base text-text has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:checked]:text-primary-soft-fg';
/** The yes/no radio is `sr-only`, so its label must show the focus ring of the radio (WCAG 2.4.7). */
const SR_ONLY_FOCUS_CLASS =
  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus';
const INPUT_CLASS =
  'min-h-14 w-full rounded-card border bg-surface-raised px-4 text-base text-text placeholder:text-text-muted';

/** One question per block with large touch targets (section 6.1, phone first). */
export function QuestionField({ question, value, onChange, error }: QuestionFieldProps) {
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const describedBy =
    [question.help ? helpId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  const borderClass = error ? 'border-danger' : 'border-border-strong';
  const invalid = error ? true : undefined;

  const control = (() => {
    switch (question.type) {
      case 'BOOLEAN':
        return (
          <div
            className="grid grid-cols-2 gap-3"
            role="radiogroup"
            aria-describedby={describedBy}
            aria-invalid={invalid}
          >
            {[true, false].map((option) => (
              <label
                key={String(option)}
                className={cn(OPTION_CLASS, borderClass, SR_ONLY_FOCUS_CLASS, 'justify-center')}
              >
                <input
                  type="radio"
                  name={id}
                  className="sr-only"
                  checked={value === option}
                  onChange={() => onChange(option)}
                />
                <span className="font-semibold">
                  {option ? t('anamnesis.answerYes') : t('anamnesis.answerNo')}
                </span>
              </label>
            ))}
          </div>
        );
      case 'CHOICE':
        return (
          <div
            className="flex flex-col gap-2"
            role="radiogroup"
            aria-describedby={describedBy}
            aria-invalid={invalid}
          >
            {(question.options ?? []).map((option) => (
              <label key={option.value} className={cn(OPTION_CLASS, borderClass)}>
                <input
                  type="radio"
                  name={id}
                  className="size-5 accent-primary"
                  checked={value === option.value}
                  onChange={() => onChange(option.value)}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        );
      case 'MULTI_CHOICE': {
        const selected = Array.isArray(value) ? value : [];
        return (
          <div className="flex flex-col gap-2" role="group" aria-describedby={describedBy}>
            {(question.options ?? []).map((option) => (
              <label key={option.value} className={cn(OPTION_CLASS, borderClass)}>
                <input
                  type="checkbox"
                  aria-invalid={invalid}
                  className="size-5 accent-primary"
                  checked={selected.includes(option.value)}
                  onChange={(e) =>
                    onChange(
                      e.target.checked
                        ? [...selected, option.value]
                        : selected.filter((v) => v !== option.value),
                    )
                  }
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        );
      }
      case 'LONG_TEXT':
        return (
          <textarea
            id={id}
            rows={4}
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
            className={cn(INPUT_CLASS, borderClass, 'py-3')}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value)}
          />
        );
      case 'NUMBER':
        return (
          <input
            id={id}
            type="number"
            inputMode="decimal"
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
            className={cn(INPUT_CLASS, borderClass)}
            value={typeof value === 'number' ? value : ''}
            onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
          />
        );
      case 'DATE':
        return (
          <input
            id={id}
            type="date"
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
            className={cn(INPUT_CLASS, borderClass)}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
          />
        );
      default:
        return (
          <input
            id={id}
            type="text"
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
            className={cn(INPUT_CLASS, borderClass)}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value)}
          />
        );
    }
  })();

  const usesLabel = ['TEXT', 'LONG_TEXT', 'NUMBER', 'DATE'].includes(question.type);
  const title = (
    <span className="text-lg font-semibold text-text">
      {question.label}
      {!question.required && (
        <span className="ml-1 text-sm font-normal text-text-muted">
          {t('anamnesis.optionalMark')}
        </span>
      )}
    </span>
  );

  return (
    <div
      className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
      data-question-id={question.id}
    >
      {usesLabel ? (
        <label htmlFor={id}>{title}</label>
      ) : (
        <p id={`${id}-legend`} aria-hidden="true">
          {title}
        </p>
      )}
      {question.help && (
        <p id={helpId} className="text-sm text-text-muted">
          {question.help}
        </p>
      )}
      {usesLabel ? (
        control
      ) : (
        <fieldset aria-labelledby={`${id}-legend`} className="min-w-0">
          <legend className="sr-only">{question.label}</legend>
          {control}
        </fieldset>
      )}
      {error && (
        <p id={errorId} className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
