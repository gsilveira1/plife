import type { AnamnesisAnswers, ClientModality, TemplateSchema } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';
import { formatAnswer } from './format.ts';
import { visibleQuestionsOf, visibleSections } from './visibility.ts';

export interface AnswerSummaryProps {
  schema: TemplateSchema;
  modality: ClientModality;
  answers: AnamnesisAnswers;
  /** When given, each section shows an edit button (review step of the client form). */
  onEditSection?: (sectionIndex: number) => void;
}

/** Read-only answers grouped by section. Shared by the client review step and the trainer view. */
export function AnswerSummary({ schema, modality, answers, onEditSection }: AnswerSummaryProps) {
  const sections = visibleSections(schema, modality, answers);
  return (
    <div className="flex flex-col gap-4">
      {sections.map((section) => {
        const index = schema.sections.indexOf(section);
        return (
          <section
            key={section.id}
            aria-labelledby={`summary-${section.id}`}
            className="rounded-card border border-border bg-surface-raised p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 id={`summary-${section.id}`} className="text-lg font-semibold text-text">
                {section.title}
              </h2>
              {onEditSection && (
                <button
                  type="button"
                  onClick={() => onEditSection(index)}
                  className="min-h-10 rounded-card px-3 text-sm font-medium text-primary underline"
                >
                  {t('anamnesis.editSection')}
                </button>
              )}
            </div>
            <dl className="mt-3 flex flex-col gap-3">
              {visibleQuestionsOf(section, modality, answers).map((question) => {
                const flagged = question.medicalFlag && answers[question.id] === true;
                return (
                  <div key={question.id} className="flex flex-col gap-0.5">
                    <dt className="text-sm text-text-muted">{question.label}</dt>
                    <dd
                      className={
                        flagged ? 'font-semibold text-danger-soft-fg' : 'font-medium text-text'
                      }
                    >
                      {formatAnswer(question, answers[question.id])}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        );
      })}
    </div>
  );
}
