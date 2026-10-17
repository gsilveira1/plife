import type {
  AnamnesisAnswers,
  AnswerValue,
  ClientModality,
  Question,
  Section,
  ShowIf,
  TemplateSchema,
} from '@personallife/contracts';

/**
 * Pure rules of the anamnesis (section 8.4). The web app has the same functions in
 * `apps/web/src/features/anamnesis/visibility.ts`; keep the two files equal.
 */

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
    const matches = (candidate: AnswerValue): boolean =>
      showIf.answer!.equals.some((expected) => expected === candidate);
    if (Array.isArray(value)) {
      if (!value.some((item) => matches(item))) return false;
    } else if (!matches(value)) return false;
  }
  return true;
}

/** Sections that the modality shows. The section rule does not depend on answers of other sections. */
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

/** Removes the sections that the modality hides. Question-level `showIf` stays for the client page. */
export function schemaForModality(
  schema: TemplateSchema,
  modality: ClientModality,
): TemplateSchema {
  return {
    sections: schema.sections.filter((section) => {
      const allowed = section.showIf?.modality;
      return !allowed || allowed.includes(modality);
    }),
  };
}

function isBlank(value: AnswerValue | undefined): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

/** True when the value has the shape that the question type needs. */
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

export interface AnswerIssue {
  path: string;
  message: string;
}

/**
 * Validates the answers against the schema: required visible questions must have a value, each value
 * must match the question type, and unknown question ids are rejected. Hidden questions are ignored.
 */
export function validateAnswers(
  schema: TemplateSchema,
  modality: ClientModality,
  answers: AnamnesisAnswers,
): AnswerIssue[] {
  const issues: AnswerIssue[] = [];
  const known = new Set(schema.sections.flatMap((s) => s.questions.map((q) => q.id)));
  for (const id of Object.keys(answers)) {
    if (!known.has(id)) issues.push({ path: `answers.${id}`, message: 'Unknown question' });
  }
  for (const question of visibleQuestions(schema, modality, answers)) {
    const value = answers[question.id];
    if (isBlank(value)) {
      if (question.required)
        issues.push({ path: `answers.${question.id}`, message: 'Answer is required' });
      continue;
    }
    if (!answerMatchesType(question, value as AnswerValue))
      issues.push({ path: `answers.${question.id}`, message: 'Answer has the wrong type' });
  }
  return issues;
}

/** Keeps only the answers of visible questions. Answers of hidden questions are never stored. */
export function pruneHiddenAnswers(
  schema: TemplateSchema,
  modality: ClientModality,
  answers: AnamnesisAnswers,
): AnamnesisAnswers {
  const out: AnamnesisAnswers = {};
  for (const question of visibleQuestions(schema, modality, answers)) {
    const value = answers[question.id];
    if (value !== undefined) out[question.id] = value;
  }
  return out;
}

/** RN38: any visible question with `medicalFlag` answered `true` raises the medical clearance alert. */
export function medicalClearanceAlert(
  schema: TemplateSchema,
  modality: ClientModality,
  answers: AnamnesisAnswers,
): boolean {
  return visibleQuestions(schema, modality, answers).some(
    (question) => question.medicalFlag && answers[question.id] === true,
  );
}

/**
 * Structural checks of a template beyond the Zod shape: unique ids, `showIf.answer` that points to an
 * existing question, and options on the choice questions.
 */
export function validateTemplateSchema(schema: TemplateSchema): AnswerIssue[] {
  const issues: AnswerIssue[] = [];
  const questionIds = new Set<string>();
  const sectionIds = new Set<string>();
  schema.sections.forEach((section, sectionIndex) => {
    if (sectionIds.has(section.id))
      issues.push({ path: `sections.${sectionIndex}.id`, message: 'Duplicate section id' });
    sectionIds.add(section.id);
    section.questions.forEach((question, questionIndex) => {
      const path = `sections.${sectionIndex}.questions.${questionIndex}`;
      if (questionIds.has(question.id))
        issues.push({ path: `${path}.id`, message: 'Duplicate question id' });
      questionIds.add(question.id);
      if (
        (question.type === 'CHOICE' || question.type === 'MULTI_CHOICE') &&
        (question.options ?? []).length === 0
      )
        issues.push({ path: `${path}.options`, message: 'Choice questions need options' });
    });
  });
  const checkRef = (showIf: ShowIf | undefined, path: string, self: string | null): void => {
    const ref = showIf?.answer?.questionId;
    if (!ref) return;
    if (!questionIds.has(ref))
      issues.push({ path, message: `showIf.answer.questionId "${ref}" does not exist` });
    else if (ref === self)
      issues.push({ path, message: 'A question cannot depend on its own answer' });
  };
  schema.sections.forEach((section, sectionIndex) => {
    checkRef(section.showIf, `sections.${sectionIndex}.showIf`, null);
    section.questions.forEach((question, questionIndex) => {
      checkRef(
        question.showIf,
        `sections.${sectionIndex}.questions.${questionIndex}.showIf`,
        question.id,
      );
    });
  });
  return issues;
}

/** Expiry rule (RN19): a pending anamnesis is expired when `now` is at or after `expiresAt`. */
export function isPastExpiry(expiresAt: Date, now: Date): boolean {
  return expiresAt.getTime() <= now.getTime();
}

export const ANAMNESIS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
