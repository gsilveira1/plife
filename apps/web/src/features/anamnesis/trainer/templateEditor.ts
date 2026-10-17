/** Editable model of a template and the pure conversions to and from the contract schema. */
import {
  ClientModality,
  type AnamnesisTemplate,
  type Question,
  type QuestionType,
  type Section,
  type ShowIf,
  type TemplateSchema,
} from '@personallife/contracts';

export interface EditableQuestion {
  id: string;
  label: string;
  help: string;
  type: QuestionType;
  required: boolean;
  medicalFlag: boolean;
  /** One option per line: `value|label` or only `label`. */
  optionsText: string;
  /** Answer dependency kept as-is; the editor does not change it. */
  showIf: ShowIf | undefined;
}

export interface EditableSection {
  id: string;
  title: string;
  description: string;
  /** Empty list = all modalities. */
  modalities: ClientModality[];
  questions: EditableQuestion[];
}

export interface EditableTemplate {
  name: string;
  sections: EditableSection[];
}

export interface EditorIssue {
  sectionIndex: number;
  questionIndex: number | null;
  code: 'name' | 'sectionTitle' | 'sectionQuestions' | 'questionLabel' | 'questionOptions';
}

export const QUESTION_TYPES: QuestionType[] = [
  'BOOLEAN',
  'TEXT',
  'LONG_TEXT',
  'NUMBER',
  'DATE',
  'CHOICE',
  'MULTI_CHOICE',
];

export const MODALITIES: ClientModality[] = ClientModality.options;

export function hasOptions(type: QuestionType): boolean {
  return type === 'CHOICE' || type === 'MULTI_CHOICE';
}

export function optionsToText(options: Question['options']): string {
  return (options ?? []).map((o) => `${o.value}|${o.label}`).join('\n');
}

export function parseOptions(text: string): { value: string; label: string }[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [value, ...rest] = line.split('|');
      const label = rest.join('|').trim();
      return { value: slug(value ?? ''), label: label || (value ?? '').trim() };
    });
}

/** Question and section ids: lower-case ascii, digits, `_`, `.`, and `-` (the `QuestionId` contract). */
export function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

export function toEditable(template: AnamnesisTemplate): EditableTemplate {
  return {
    name: template.name,
    sections: template.schema.sections.map((section) => ({
      id: section.id,
      title: section.title,
      description: section.description ?? '',
      modalities: section.showIf?.modality ?? [],
      questions: section.questions.map((question) => ({
        id: question.id,
        label: question.label,
        help: question.help ?? '',
        type: question.type,
        required: question.required,
        medicalFlag: question.medicalFlag,
        optionsText: optionsToText(question.options),
        showIf: question.showIf,
      })),
    })),
  };
}

let seq = 0;
export function newSection(): EditableSection {
  seq += 1;
  return {
    id: `secao_${Date.now().toString(36)}_${seq}`,
    title: '',
    description: '',
    modalities: [],
    questions: [newQuestion()],
  };
}

export function newQuestion(): EditableQuestion {
  seq += 1;
  return {
    id: `pergunta_${Date.now().toString(36)}_${seq}`,
    label: '',
    help: '',
    type: 'TEXT',
    required: false,
    medicalFlag: false,
    optionsText: '',
    showIf: undefined,
  };
}

export function validateEditable(template: EditableTemplate): EditorIssue[] {
  const issues: EditorIssue[] = [];
  if (template.name.trim().length < 2)
    issues.push({ sectionIndex: -1, questionIndex: null, code: 'name' });
  template.sections.forEach((section, sectionIndex) => {
    if (section.title.trim().length === 0)
      issues.push({ sectionIndex, questionIndex: null, code: 'sectionTitle' });
    if (section.questions.length === 0)
      issues.push({ sectionIndex, questionIndex: null, code: 'sectionQuestions' });
    section.questions.forEach((question, questionIndex) => {
      if (question.label.trim().length === 0)
        issues.push({ sectionIndex, questionIndex, code: 'questionLabel' });
      if (hasOptions(question.type) && parseOptions(question.optionsText).length === 0)
        issues.push({ sectionIndex, questionIndex, code: 'questionOptions' });
    });
  });
  return issues;
}

/** Converts the editable model to the contract schema. Call `validateEditable` first. */
export function toSchema(template: EditableTemplate): TemplateSchema {
  const sections: Section[] = template.sections.map((section) => {
    const out: Section = {
      id: slug(section.id) || slug(section.title),
      title: section.title.trim(),
      questions: section.questions.map((question) => {
        const q: Question = {
          id: slug(question.id) || slug(question.label),
          label: question.label.trim(),
          type: question.type,
          required: question.required,
          medicalFlag: question.medicalFlag,
        };
        if (question.help.trim()) q.help = question.help.trim();
        if (hasOptions(question.type)) q.options = parseOptions(question.optionsText);
        if (question.showIf) q.showIf = question.showIf;
        return q;
      }),
    };
    if (section.description.trim()) out.description = section.description.trim();
    if (section.modalities.length > 0) out.showIf = { modality: section.modalities };
    return out;
  });
  return { sections };
}

export function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item as T);
  return copy;
}
