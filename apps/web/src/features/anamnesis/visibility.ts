/**
 * Pure visibility and validation rules of the anamnesis (section 8.4). The API has the same functions
 * in `apps/api/src/anamnesis/rules.ts`; keep the two files equal. Used by the client form and by the
 * trainer read-only view.
 */
import type {
  AnamnesisAnswers,
  AnswerValue,
  ClientModality,
  Question,
  Section,
  ShowIf,
  TemplateSchema,
} from '@personallife/contracts';

/** True when every condition of `showIf` holds. A missing `showIf` is always visible. */
export function matchesShowIf(
  showIf: ShowIf | undefined,
  modality: ClientModality,
  answers: AnamnesisAnswers,
): boolean {
  if (!showIf) return true;
  if (showIf.modality && !showIf.modality.includes(modality)) return false;
  if (showIf.answer) {
    const value = answers[showIf.answer.questionId];
    if (value === undefined || value === null) return false;
    const equals = showIf.answer.equals;
    const matches = (candidate: AnswerValue): boolean =>
      equals.some((expected) => expected === candidate);
    if (Array.isArray(value)) {
      if (!value.some((item) => matches(item))) return false;
    } else if (!matches(value)) return false;
  }
  return true;
}

export function visibleSections(
  schema: TemplateSchema,
  modality: ClientModality,
  answers: AnamnesisAnswers,
): Section[] {
  return schema.sections.filter((section) => matchesShowIf(section.showIf, modality, answers));
}

/** Questions that are visible for the modality and the answers given so far, in the order of the template. */
export function visibleQuestions(
  schema: TemplateSchema,
  modality: ClientModality,
  answers: AnamnesisAnswers,
): Question[] {
  const out: Question[] = [];
  for (const section of visibleSections(schema, modality, answers)) {
    for (const question of section.questions) {
      if (matchesShowIf(question.showIf, modality, answers)) out.push(question);
    }
  }
  return out;
}

/** Visible questions of one section (the client form shows one section at a time). */
export function visibleQuestionsOf(
  section: Section,
  modality: ClientModality,
  answers: AnamnesisAnswers,
): Question[] {
  return section.questions.filter((question) => matchesShowIf(question.showIf, modality, answers));
}

export function isBlank(value: AnswerValue | null | undefined): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

export function answerMatchesType(question: Question, value: AnswerValue): boolean {
  switch (question.type) {
    case 'BOOLEAN':
      return typeof value === 'boolean';
    case 'NUMBER':
      return typeof value === 'number' && Number.isFinite(value);
    case 'TEXT':
    case 'LONG_TEXT':
      return typeof value === 'string';
    case 'DATE':
      return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
    case 'CHOICE':
      return (
        typeof value === 'string' &&
        (question.options ?? []).some((option) => option.value === value)
      );
    case 'MULTI_CHOICE':
      return (
        Array.isArray(value) &&
        value.every((item) => (question.options ?? []).some((option) => option.value === item))
      );
  }
}

export type AnswerIssueCode = 'required' | 'type';

export interface AnswerIssue {
  questionId: string;
  code: AnswerIssueCode;
}

/** Issues of the visible questions: missing required answers and values of the wrong type. */
export function validateAnswers(
  schema: TemplateSchema,
  modality: ClientModality,
  answers: AnamnesisAnswers,
): AnswerIssue[] {
  const issues: AnswerIssue[] = [];
  for (const question of visibleQuestions(schema, modality, answers)) {
    const value = answers[question.id];
    if (isBlank(value)) {
      if (question.required) issues.push({ questionId: question.id, code: 'required' });
      continue;
    }
    if (!answerMatchesType(question, value as AnswerValue))
      issues.push({ questionId: question.id, code: 'type' });
  }
  return issues;
}

/** Keeps only the answers of visible questions: what the client sends to the API. */
export function pruneHiddenAnswers(
  schema: TemplateSchema,
  modality: ClientModality,
  answers: AnamnesisAnswers,
): AnamnesisAnswers {
  const out: AnamnesisAnswers = {};
  for (const question of visibleQuestions(schema, modality, answers)) {
    const value = answers[question.id];
    if (value !== undefined && !isBlank(value)) out[question.id] = value;
  }
  return out;
}

/** RN38: any visible question with `medicalFlag` answered `true`. */
export function medicalClearanceAlert(
  schema: TemplateSchema,
  modality: ClientModality,
  answers: AnamnesisAnswers,
): boolean {
  return visibleQuestions(schema, modality, answers).some(
    (question) => question.medicalFlag && answers[question.id] === true,
  );
}

/** Expiry rule (RN19): expired at the exact instant of `expiresAt` and after it. */
export function isPastExpiry(expiresAt: string | number | Date, now: number): boolean {
  const at = typeof expiresAt === 'number' ? expiresAt : new Date(expiresAt).getTime();
  return at <= now;
}
