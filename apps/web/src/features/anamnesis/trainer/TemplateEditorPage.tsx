import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import type { AnamnesisTemplate } from '@personallife/contracts';
import { Button } from '../../../components/Button.tsx';
import { EmptyState } from '../../../components/EmptyState.tsx';
import { Input } from '../../../components/Input.tsx';
import { PageHeader } from '../../../components/PageHeader.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { t, tError } from '../../../i18n/index.ts';
import type { Container } from '../../../services/container.ts';
import { isHttpError } from '../../../services/http.ts';
import { fetchTemplate, saveTemplate, templateQueryKey, templatesQueryKey } from '../api.ts';
import {
  MODALITIES,
  QUESTION_TYPES,
  hasOptions,
  move,
  newQuestion,
  newSection,
  toEditable,
  toSchema,
  validateEditable,
  type EditableQuestion,
  type EditableSection,
  type EditableTemplate,
  type EditorIssue,
} from './templateEditor.ts';

export interface TemplateEditorPageProps {
  container: Container;
  templateId: string;
}

const FIELD =
  'min-h-11 w-full rounded-card border border-border bg-surface-raised px-3 text-base text-text';

/** `/anamnesis-templates/$id/edit`: a simple editor. Saving creates a new version (or a tenant copy of the platform template). */
export function TemplateEditorPage({ container, templateId }: TemplateEditorPageProps) {
  const template = useQuery({
    queryKey: templateQueryKey(templateId),
    queryFn: () => fetchTemplate(container.http, templateId),
  });
  if (template.isPending) return <Skeleton lines={8} />;
  if (template.isError)
    return (
      <EmptyState
        title={isHttpError(template.error) ? tError(template.error.code) : t('common.networkError')}
        action={
          <Button variant="secondary" onClick={() => void template.refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  return <Editor container={container} template={template.data} />;
}

function Editor({ container, template }: { container: Container; template: AnamnesisTemplate }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<EditableTemplate>(() => toEditable(template));
  const [issues, setIssues] = useState<EditorIssue[]>([]);
  const isPlatform = template.tenantId === null;

  const save = useMutation({
    mutationFn: () =>
      saveTemplate(container.http, {
        name: draft.name.trim(),
        schema: toSchema(draft),
        previousTemplateId: template.id,
      }),
    onSuccess: async (saved) => {
      container.uiStore
        .getState()
        .pushToast(t('anamnesis.templateSaved', { version: saved.version }), 'success');
      await queryClient.invalidateQueries({ queryKey: templatesQueryKey });
      await navigate({ to: '/anamnesis-templates' });
    },
    onError: (error) => {
      container.uiStore
        .getState()
        .pushToast(isHttpError(error) ? tError(error.code) : t('common.networkError'), 'error');
      if (!isHttpError(error) || error.status >= 500)
        container.telemetry.trackError(error, { component: 'TemplateEditorPage.save' });
    },
  });

  function updateSection(index: number, patch: Partial<EditableSection>) {
    setDraft((d) => ({
      ...d,
      sections: d.sections.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    }));
  }
  function updateQuestion(
    sectionIndex: number,
    questionIndex: number,
    patch: Partial<EditableQuestion>,
  ) {
    setDraft((d) => ({
      ...d,
      sections: d.sections.map((s, i) =>
        i === sectionIndex
          ? {
              ...s,
              questions: s.questions.map((q, j) => (j === questionIndex ? { ...q, ...patch } : q)),
            }
          : s,
      ),
    }));
  }
  function issueOf(sectionIndex: number, questionIndex: number | null): EditorIssue | undefined {
    return issues.find((i) => i.sectionIndex === sectionIndex && i.questionIndex === questionIndex);
  }
  function submit() {
    const found = validateEditable(draft);
    setIssues(found);
    if (found.length > 0) {
      container.uiStore.getState().pushToast(t('anamnesis.templateInvalid'), 'warning');
      return;
    }
    save.mutate();
  }

  const nameIssue = issues.find((i) => i.code === 'name');

  return (
    <>
      <PageHeader
        title={t('anamnesis.editorTitle')}
        subtitle={t('anamnesis.editorSubtitle')}
        leading={
          <Link to="/anamnesis-templates" className="text-sm text-primary underline">
            {t('common.back')}
          </Link>
        }
      />
      {isPlatform && (
        <p
          role="note"
          className="mb-4 rounded-card bg-primary-soft p-3 text-sm text-primary-soft-fg"
        >
          {t('anamnesis.editorPlatformNotice')}
        </p>
      )}
      <form
        noValidate
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Input
          label={t('anamnesis.templateName')}
          value={draft.name}
          required
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          error={nameIssue ? t('anamnesis.templateNameRequired') : undefined}
        />
        {draft.sections.map((section, sectionIndex) => (
          <fieldset
            key={section.id}
            className="flex flex-col gap-4 rounded-card border border-border bg-surface-raised p-4"
          >
            <legend className="px-1 text-base font-semibold text-text">
              {section.title || t('anamnesis.sectionTitle')}
            </legend>
            <Input
              label={t('anamnesis.sectionTitle')}
              value={section.title}
              required
              onChange={(e) => updateSection(sectionIndex, { title: e.target.value })}
              error={
                issueOf(sectionIndex, null)?.code === 'sectionTitle'
                  ? t('anamnesis.sectionNeedsTitle')
                  : issueOf(sectionIndex, null)?.code === 'sectionQuestions'
                    ? t('anamnesis.sectionNeedsQuestion')
                    : undefined
              }
            />
            <Input
              label={t('anamnesis.sectionDescription')}
              value={section.description}
              onChange={(e) => updateSection(sectionIndex, { description: e.target.value })}
            />
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-text">{t('anamnesis.sectionShowIf')}</p>
              <div className="flex flex-wrap gap-2">
                <label className="flex min-h-11 items-center gap-2 rounded-card border border-border px-3 text-sm">
                  <input
                    type="checkbox"
                    className="size-5 accent-primary"
                    checked={section.modalities.length === 0}
                    onChange={() => updateSection(sectionIndex, { modalities: [] })}
                  />
                  {t('anamnesis.sectionShowIfAll')}
                </label>
                {MODALITIES.map((modality) => (
                  <label
                    key={modality}
                    className="flex min-h-11 items-center gap-2 rounded-card border border-border px-3 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="size-5 accent-primary"
                      checked={section.modalities.includes(modality)}
                      onChange={(e) =>
                        updateSection(sectionIndex, {
                          modalities: e.target.checked
                            ? [...section.modalities, modality]
                            : section.modalities.filter((m) => m !== modality),
                        })
                      }
                    />
                    {t(`anamnesis.modality${modality}`)}
                  </label>
                ))}
              </div>
            </div>
            <ol className="flex flex-col gap-3">
              {section.questions.map((question, questionIndex) => {
                const issue = issueOf(sectionIndex, questionIndex);
                return (
                  <li
                    key={question.id}
                    className="flex flex-col gap-3 rounded-card border border-border bg-surface p-3"
                  >
                    <Input
                      label={t('anamnesis.questionLabel')}
                      value={question.label}
                      required
                      onChange={(e) =>
                        updateQuestion(sectionIndex, questionIndex, { label: e.target.value })
                      }
                      error={
                        issue?.code === 'questionLabel'
                          ? t('anamnesis.questionNeedsLabel')
                          : undefined
                      }
                    />
                    <Input
                      label={t('anamnesis.questionHelp')}
                      value={question.help}
                      onChange={(e) =>
                        updateQuestion(sectionIndex, questionIndex, { help: e.target.value })
                      }
                    />
                    <label className="flex flex-col gap-1 text-sm font-medium text-text">
                      {t('anamnesis.questionType')}
                      <select
                        className={FIELD}
                        value={question.type}
                        onChange={(e) =>
                          updateQuestion(sectionIndex, questionIndex, {
                            type: e.target.value as EditableQuestion['type'],
                          })
                        }
                      >
                        {QUESTION_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {t(`anamnesis.type${type}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {hasOptions(question.type) && (
                      <label className="flex flex-col gap-1 text-sm font-medium text-text">
                        {t('anamnesis.questionOptions')}
                        <textarea
                          rows={3}
                          className={`${FIELD} py-2`}
                          value={question.optionsText}
                          aria-invalid={issue?.code === 'questionOptions' ? true : undefined}
                          onChange={(e) =>
                            updateQuestion(sectionIndex, questionIndex, {
                              optionsText: e.target.value,
                            })
                          }
                        />
                        {issue?.code === 'questionOptions' && (
                          <span role="alert" className="text-sm font-normal text-danger">
                            {t('anamnesis.questionNeedsOptions')}
                          </span>
                        )}
                      </label>
                    )}
                    <div className="flex flex-wrap gap-3">
                      <label className="flex min-h-11 items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="size-5 accent-primary"
                          checked={question.required}
                          onChange={(e) =>
                            updateQuestion(sectionIndex, questionIndex, {
                              required: e.target.checked,
                            })
                          }
                        />
                        {t('anamnesis.questionRequired')}
                      </label>
                      {question.type === 'BOOLEAN' && (
                        <label className="flex min-h-11 items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="size-5 accent-primary"
                            checked={question.medicalFlag}
                            onChange={(e) =>
                              updateQuestion(sectionIndex, questionIndex, {
                                medicalFlag: e.target.checked,
                              })
                            }
                          />
                          {t('anamnesis.questionMedicalFlag')}
                        </label>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="ghost"
                        onClick={() =>
                          updateSection(sectionIndex, {
                            questions: move(section.questions, questionIndex, questionIndex - 1),
                          })
                        }
                        disabled={questionIndex === 0}
                        aria-label={`${t('anamnesis.moveUp')}: ${question.label}`}
                      >
                        ↑
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          updateSection(sectionIndex, {
                            questions: move(section.questions, questionIndex, questionIndex + 1),
                          })
                        }
                        disabled={questionIndex === section.questions.length - 1}
                        aria-label={`${t('anamnesis.moveDown')}: ${question.label}`}
                      >
                        ↓
                      </Button>
                      <Button
                        variant="danger"
                        onClick={() =>
                          updateSection(sectionIndex, {
                            questions: section.questions.filter((_, j) => j !== questionIndex),
                          })
                        }
                      >
                        {t('anamnesis.removeQuestion')}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onClick={() =>
                  updateSection(sectionIndex, { questions: [...section.questions, newQuestion()] })
                }
              >
                {t('anamnesis.addQuestion')}
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    sections: move(d.sections, sectionIndex, sectionIndex - 1),
                  }))
                }
                disabled={sectionIndex === 0}
                aria-label={`${t('anamnesis.moveUp')}: ${section.title}`}
              >
                ↑
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    sections: move(d.sections, sectionIndex, sectionIndex + 1),
                  }))
                }
                disabled={sectionIndex === draft.sections.length - 1}
                aria-label={`${t('anamnesis.moveDown')}: ${section.title}`}
              >
                ↓
              </Button>
              <Button
                variant="danger"
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    sections: d.sections.filter((_, i) => i !== sectionIndex),
                  }))
                }
                disabled={draft.sections.length === 1}
              >
                {t('anamnesis.removeSection')}
              </Button>
            </div>
          </fieldset>
        ))}
        <Button
          variant="secondary"
          onClick={() => setDraft((d) => ({ ...d, sections: [...d.sections, newSection()] }))}
        >
          {t('anamnesis.addSection')}
        </Button>
        <Button
          type="submit"
          size="lg"
          loading={save.isPending}
          loadingLabel={t('anamnesis.saveTemplateLoading')}
        >
          {t('anamnesis.saveTemplate')}
        </Button>
      </form>
    </>
  );
}
