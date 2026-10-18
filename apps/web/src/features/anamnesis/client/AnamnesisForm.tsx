import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { AnamnesisAnswers, LinkAnamnesisView } from '@personallife/contracts';
import type { AnswerValue } from '../../../stores/anamnesisDraftStore.ts';
import { Button } from '../../../components/Button.tsx';
import { EmptyState } from '../../../components/EmptyState.tsx';
import { focusFirstInvalid, focusProgrammatically } from '../../../components/focus.ts';
import { Modal } from '../../../components/Modal.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { t, tError } from '../../../i18n/index.ts';
import type { Container } from '../../../services/container.ts';
import { isHttpError, isNetworkError } from '../../../services/http.ts';
import { useSync } from '../../../app/hooks.ts';
import { AnswerSummary } from '../AnswerSummary.tsx';
import { fetchLinkAnamnesis, linkAnamnesisQueryKey, submitLinkAnamnesis } from '../api.ts';
import { formatDateTime } from '../../../utils/dates.ts';
import {
  isPastExpiry,
  pruneHiddenAnswers,
  validateAnswers,
  visibleQuestionsOf,
  visibleSections,
  type AnswerIssue,
} from '../visibility.ts';
import { QuestionField } from './QuestionField.tsx';

export interface AnamnesisFormProps {
  container: Container;
  /** Link token of the page: the key of the local draft. */
  token: string;
  now?: () => number;
}

type FieldErrors = Record<string, string>;

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Answers without `null` values, in the shape the API accepts. */
function filledOf(answers: Record<string, AnswerValue>): AnamnesisAnswers {
  const out: AnamnesisAnswers = {};
  for (const [id, value] of Object.entries(answers)) if (value !== null) out[id] = value;
  return out;
}

function issuesToErrors(issues: AnswerIssue[]): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of issues)
    out[issue.questionId] =
      issue.code === 'required' ? t('anamnesis.answerRequired') : t('anamnesis.answerInvalid');
  return out;
}

/** Client anamnesis (RN19): one section at a time, local draft, review step, single online submission. */
export function AnamnesisForm({ container, token, now = () => Date.now() }: AnamnesisFormProps) {
  const queryClient = useQueryClient();
  const online = useSync((s) => s.online);
  const draft = container.anamnesisDraftStore;
  const answers = useStore(draft, (s) => s.answers);
  const sectionIndex = useStore(draft, (s) => s.sectionIndex);
  const reviewed = useStore(draft, (s) => s.reviewed);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState<LinkAnamnesisView | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  /** Focus move that the next render must do: the view swap removes the focused button. */
  const focusRequest = useRef<'heading' | 'invalid' | null>(null);

  // Runs after each render. It does nothing unless a navigation or a validation asked for a focus move.
  useEffect(() => {
    const request = focusRequest.current;
    if (!request) return;
    focusRequest.current = null;
    if (request === 'invalid' && focusFirstInvalid(formRef.current)) return;
    focusProgrammatically(headingRef.current);
  });

  const view = useQuery({
    queryKey: linkAnamnesisQueryKey,
    queryFn: () => fetchLinkAnamnesis(container.http),
    networkMode: 'offlineFirst',
    staleTime: 60_000,
  });
  const data = justSubmitted ?? view.data;

  // Computed in render, before the effect below opens the draft: true when a saved draft of this link exists.
  const restoredNotice = useMemo(
    () =>
      data?.status === 'PENDING'
        ? draft.getState().hasDraftFor(token, data.templateVersion)
        : false,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recompute only when another request arrives
    [data?.id, draft, token],
  );

  useEffect(() => {
    if (!data || data.status !== 'PENDING') return;
    draft.getState().begin(token, data.templateVersion);
  }, [data, draft, token]);

  const filled = useMemo(() => filledOf(answers), [answers]);
  const sections = useMemo(
    () => (data ? visibleSections(data.schema, data.modality, filled) : []),
    [data, filled],
  );
  const currentIndex = Math.min(sectionIndex, Math.max(0, sections.length - 1));
  const section = sections[currentIndex];

  const submit = useMutation({
    mutationFn: (payload: AnamnesisAnswers) => submitLinkAnamnesis(container.http, payload),
    onSuccess: (result) => {
      draft.getState().clear();
      queryClient.setQueryData(linkAnamnesisQueryKey, result);
      setJustSubmitted(result);
      container.telemetry.trackEvent('anamnesis.submit');
    },
    onError: async (error) => {
      if (isHttpError(error, 'ANAMNESIS_ALREADY_SUBMITTED')) {
        draft.getState().clear();
        container.uiStore.getState().pushToast(tError(error.code), 'warning');
        await queryClient.invalidateQueries({ queryKey: linkAnamnesisQueryKey });
        return;
      }
      if (isHttpError(error, 'VALIDATION_FAILED')) {
        const fieldErrors: FieldErrors = {};
        for (const e of error.problem.errors ?? [])
          fieldErrors[e.path.replace(/^answers\./, '')] = t('anamnesis.answerInvalid');
        setErrors(fieldErrors);
        const firstId = Object.keys(fieldErrors)[0];
        const index = sections.findIndex((s) => s.questions.some((q) => q.id === firstId));
        if (index >= 0) {
          draft.getState().setSectionIndex(index);
          draft.getState().setReviewed(false);
        }
        focusRequest.current = 'invalid';
        setFormError(t('anamnesis.templateInvalid'));
        return;
      }
      if (isHttpError(error)) {
        setFormError(tError(error.code));
        if (error.status >= 500)
          container.telemetry.trackError(error, { component: 'AnamnesisForm' });
        if (error.code === 'ANAMNESIS_EXPIRED' || error.code === 'LINK_EXPIRED')
          await queryClient.invalidateQueries({ queryKey: linkAnamnesisQueryKey });
        return;
      }
      if (isNetworkError(error)) {
        setFormError(t('anamnesis.submitOffline'));
        return;
      }
      container.telemetry.trackError(error, { component: 'AnamnesisForm' });
      setFormError(t('common.unknownError'));
    },
  });

  if (view.isPending && !data) return <Skeleton lines={6} />;
  if (view.isError && !data) {
    const error = view.error;
    const code = isHttpError(error) ? error.code : undefined;
    if (code === 'LINK_EXPIRED' || code === 'ANAMNESIS_EXPIRED') return <ExpiredState />;
    return (
      <EmptyState
        title={isHttpError(error) ? tError(error.code) : t('common.networkError')}
        action={
          <Button variant="secondary" onClick={() => void view.refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }
  if (!data) return null;

  if (
    data.status === 'EXPIRED' ||
    (data.status === 'PENDING' && isPastExpiry(data.expiresAt, now()))
  )
    return <ExpiredState />;

  if (data.status === 'SUBMITTED') {
    return (
      <div className="flex flex-col gap-4">
        {justSubmitted ? (
          <EmptyState
            icon="✅"
            title={t('anamnesis.successTitle')}
            body={t('anamnesis.successBody')}
          />
        ) : (
          <section
            role="status"
            className="rounded-card border border-border bg-success-soft p-4 text-success-soft-fg"
          >
            <h2 className="font-semibold">{t('anamnesis.submittedTitle')}</h2>
            <p className="text-sm">
              {t('anamnesis.submittedBody', {
                date: data.submittedAt ? formatDateTime(data.submittedAt) : '',
              })}
            </p>
          </section>
        )}
        {data.answers && (
          <AnswerSummary schema={data.schema} modality={data.modality} answers={data.answers} />
        )}
      </div>
    );
  }

  // PENDING: the form.
  const pending = data;
  const allIssues = validateAnswers(pending.schema, pending.modality, filled);
  const questions = section ? visibleQuestionsOf(section, data.modality, filled) : [];
  const answeredCount = questions.filter((q) => {
    const value = answers[q.id];
    return (
      value !== undefined &&
      value !== null &&
      value !== '' &&
      !(Array.isArray(value) && value.length === 0)
    );
  }).length;

  function scrollTop() {
    const el = topRef.current;
    if (el && typeof el.scrollIntoView === 'function')
      el.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }

  function validateSection(): boolean {
    if (!section) return true;
    const ids = new Set(questions.map((q) => q.id));
    const issues = allIssues.filter((i) => ids.has(i.questionId));
    setErrors(issuesToErrors(issues));
    if (issues.length > 0) {
      focusRequest.current = 'invalid';
      setFormError(t('anamnesis.pendingIssues', { count: issues.length }));
      return false;
    }
    setFormError(null);
    return true;
  }

  function goTo(index: number) {
    draft.getState().setSectionIndex(index);
    draft.getState().setReviewed(false);
    setErrors({});
    setFormError(null);
    focusRequest.current = 'heading';
    scrollTop();
  }

  function next() {
    if (!validateSection()) return;
    if (currentIndex + 1 < sections.length) goTo(currentIndex + 1);
    else {
      draft.getState().setReviewed(true);
      focusRequest.current = 'heading';
      scrollTop();
    }
  }

  function confirmSubmit() {
    setConfirming(false);
    if (allIssues.length > 0) {
      const first = allIssues[0]!;
      const index = sections.findIndex((s) => s.questions.some((q) => q.id === first.questionId));
      goTo(Math.max(0, index));
      focusRequest.current = 'invalid';
      setErrors(issuesToErrors(allIssues));
      setFormError(t('anamnesis.pendingIssues', { count: allIssues.length }));
      return;
    }
    if (!online) {
      setFormError(t('anamnesis.submitOffline'));
      return;
    }
    setFormError(null);
    submit.mutate(pruneHiddenAnswers(pending.schema, pending.modality, filled));
  }

  if (reviewed) {
    return (
      <div ref={topRef} className="flex flex-col gap-4">
        <div>
          <h2 ref={headingRef} className="text-xl font-bold text-text">
            {t('anamnesis.reviewTitle')}
          </h2>
          <p className="text-sm text-text-muted">{t('anamnesis.reviewBody')}</p>
        </div>
        <AnswerSummary
          schema={data.schema}
          modality={data.modality}
          answers={filled}
          onEditSection={goTo}
        />
        {formError && (
          <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
            {formError}
          </p>
        )}
        {!online && (
          <p role="status" className="rounded-card bg-warning p-3 text-sm text-warning-fg">
            {t('anamnesis.submitOffline')}
          </p>
        )}
        <Button
          size="lg"
          block
          onClick={() => setConfirming(true)}
          loading={submit.isPending}
          loadingLabel={t('anamnesis.submitLoading')}
          disabled={!online}
        >
          {t('anamnesis.submitAction')}
        </Button>
        <Button variant="ghost" block onClick={() => goTo(sections.length - 1)}>
          {t('common.back')}
        </Button>
        <Modal
          open={confirming}
          title={t('anamnesis.submitConfirmTitle')}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                {t('common.cancel')}
              </Button>
              <Button onClick={confirmSubmit}>{t('anamnesis.submitConfirm')}</Button>
            </>
          }
        >
          <p className="text-sm text-text-muted">{t('anamnesis.submitConfirmBody')}</p>
        </Modal>
      </div>
    );
  }

  if (!section) return <EmptyState title={t('common.notFound')} />;

  return (
    <div ref={topRef} className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">{t('anamnesis.formIntro')}</p>
      {restoredNotice && (
        <p role="status" className="rounded-card bg-primary-soft p-3 text-sm text-primary-soft-fg">
          {t('anamnesis.draftRestored')}
        </p>
      )}
      <div>
        <p className="text-xs font-medium tracking-wide text-text-muted uppercase">
          {t('anamnesis.stepOf', { current: currentIndex + 1, total: sections.length })}
        </p>
        <progress
          aria-label={t('anamnesis.progressLabel')}
          value={currentIndex + 1}
          max={sections.length}
          className="h-2 w-full accent-primary"
        />
        <h2 ref={headingRef} className="mt-2 text-xl font-bold text-text">
          {section.title}
        </h2>
        {section.description && <p className="text-sm text-text-muted">{section.description}</p>}
        <p className="text-xs text-text-muted">
          {t('anamnesis.questionsAnswered', { answered: answeredCount, total: questions.length })}
        </p>
      </div>
      <form
        ref={formRef}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          next();
        }}
      >
        {questions.map((question) => (
          <QuestionField
            key={question.id}
            question={question}
            value={answers[question.id]}
            error={errors[question.id]}
            onChange={(value) => {
              draft.getState().setAnswer(question.id, value);
              if (errors[question.id]) {
                setErrors((prev) => {
                  const rest = { ...prev };
                  delete rest[question.id];
                  return rest;
                });
              }
            }}
          />
        ))}
        {formError && (
          <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
            {formError}
          </p>
        )}
        <Button type="submit" size="lg" block>
          {currentIndex + 1 < sections.length
            ? t('anamnesis.nextSection')
            : t('anamnesis.reviewAction')}
        </Button>
        {currentIndex > 0 && (
          <Button type="button" variant="ghost" block onClick={() => goTo(currentIndex - 1)}>
            {t('anamnesis.previousSection')}
          </Button>
        )}
      </form>
    </div>
  );
}

function ExpiredState() {
  return (
    <EmptyState icon="⏳" title={t('anamnesis.expiredTitle')} body={t('anamnesis.expiredBody')} />
  );
}
