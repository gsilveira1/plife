import type { TemplateSchema } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import {
  ANAMNESIS_TTL_MS,
  isPastExpiry,
  medicalClearanceAlert,
  pruneHiddenAnswers,
  schemaForModality,
  validateAnswers,
  validateTemplateSchema,
  visibleQuestions,
} from './rules';

const schema: TemplateSchema = {
  sections: [
    {
      id: 'parq',
      title: 'PAR-Q+',
      questions: [
        { id: 'parq.heart', label: 'Coração?', type: 'BOOLEAN', required: true, medicalFlag: true },
        {
          id: 'parq.heart.details',
          label: 'Detalhes',
          type: 'LONG_TEXT',
          required: true,
          medicalFlag: false,
          showIf: { answer: { questionId: 'parq.heart', equals: [true] } },
        },
        {
          id: 'parq.joint',
          label: 'Articular?',
          type: 'BOOLEAN',
          required: false,
          medicalFlag: true,
        },
      ],
    },
    {
      id: 'goals',
      title: 'Objetivos',
      questions: [
        {
          id: 'goals.primary',
          label: 'Objetivo',
          type: 'CHOICE',
          required: true,
          medicalFlag: false,
          options: [
            { value: 'fat_loss', label: 'Emagrecer' },
            { value: 'other', label: 'Outro' },
          ],
        },
        {
          id: 'goals.other',
          label: 'Qual?',
          type: 'TEXT',
          required: true,
          medicalFlag: false,
          showIf: { answer: { questionId: 'goals.primary', equals: ['other'] } },
        },
        { id: 'goals.sleep', label: 'Sono', type: 'NUMBER', required: false, medicalFlag: false },
        { id: 'goals.start', label: 'Início', type: 'DATE', required: false, medicalFlag: false },
      ],
    },
    {
      id: 'remote',
      title: 'A distância',
      showIf: { modality: ['CONSULTORIA', 'HIBRIDO'] },
      questions: [
        {
          id: 'remote.place',
          label: 'Onde?',
          type: 'MULTI_CHOICE',
          required: true,
          medicalFlag: false,
          options: [
            { value: 'gym', label: 'Academia' },
            { value: 'home', label: 'Casa' },
          ],
        },
        {
          id: 'remote.home_equipment',
          label: 'Equipamentos em casa',
          type: 'TEXT',
          required: false,
          medicalFlag: false,
          showIf: { answer: { questionId: 'remote.place', equals: ['home'] } },
        },
      ],
    },
  ],
};

describe('visibleQuestions', () => {
  it('hides the remote section for PRESENCIAL and shows it for CONSULTORIA and HIBRIDO', () => {
    const ids = (modality: 'PRESENCIAL' | 'CONSULTORIA' | 'HIBRIDO') =>
      visibleQuestions(schema, modality, {}).map((q) => q.id);
    expect(ids('PRESENCIAL')).toEqual([
      'parq.heart',
      'parq.joint',
      'goals.primary',
      'goals.sleep',
      'goals.start',
    ]);
    expect(ids('CONSULTORIA')).toContain('remote.place');
    expect(ids('HIBRIDO')).toContain('remote.place');
  });

  it('shows a follow-up question only when the parent answer matches', () => {
    expect(
      visibleQuestions(schema, 'PRESENCIAL', { 'parq.heart': false }).map((q) => q.id),
    ).not.toContain('parq.heart.details');
    expect(
      visibleQuestions(schema, 'PRESENCIAL', { 'parq.heart': true }).map((q) => q.id),
    ).toContain('parq.heart.details');
    expect(
      visibleQuestions(schema, 'PRESENCIAL', { 'goals.primary': 'other' }).map((q) => q.id),
    ).toContain('goals.other');
  });

  it('matches a multi-choice parent when any selected value is in `equals`', () => {
    const ids = visibleQuestions(schema, 'CONSULTORIA', { 'remote.place': ['gym', 'home'] }).map(
      (q) => q.id,
    );
    expect(ids).toContain('remote.home_equipment');
    expect(
      visibleQuestions(schema, 'CONSULTORIA', { 'remote.place': ['gym'] }).map((q) => q.id),
    ).not.toContain('remote.home_equipment');
  });

  it('schemaForModality drops only the sections that the modality hides', () => {
    expect(schemaForModality(schema, 'PRESENCIAL').sections.map((s) => s.id)).toEqual([
      'parq',
      'goals',
    ]);
    expect(schemaForModality(schema, 'HIBRIDO').sections.map((s) => s.id)).toEqual([
      'parq',
      'goals',
      'remote',
    ]);
  });
});

describe('validateAnswers', () => {
  it('accepts a complete and well-typed submission', () => {
    const issues = validateAnswers(schema, 'CONSULTORIA', {
      'parq.heart': false,
      'goals.primary': 'fat_loss',
      'goals.sleep': 7,
      'goals.start': '2026-10-20',
      'remote.place': ['home'],
    });
    expect(issues).toEqual([]);
  });

  it('reports the missing required questions that are visible', () => {
    const issues = validateAnswers(schema, 'PRESENCIAL', {});
    expect(issues.map((i) => i.path)).toEqual(['answers.parq.heart', 'answers.goals.primary']);
  });

  it('requires a follow-up only when the parent answer shows it', () => {
    expect(
      validateAnswers(schema, 'PRESENCIAL', { 'parq.heart': true, 'goals.primary': 'fat_loss' }),
    ).toEqual([{ path: 'answers.parq.heart.details', message: 'Answer is required' }]);
    expect(
      validateAnswers(schema, 'PRESENCIAL', { 'parq.heart': false, 'goals.primary': 'fat_loss' }),
    ).toEqual([]);
  });

  it('rejects wrong types, unknown options, and unknown questions', () => {
    const issues = validateAnswers(schema, 'CONSULTORIA', {
      'parq.heart': 'sim',
      'goals.primary': 'nope',
      'goals.sleep': 'sete',
      'goals.start': '20/10/2026',
      'remote.place': ['pool'],
      ghost: true,
    });
    expect(issues.map((i) => i.path).sort()).toEqual(
      [
        'answers.ghost',
        'answers.goals.primary',
        'answers.goals.sleep',
        'answers.goals.start',
        'answers.parq.heart',
        'answers.remote.place',
      ].sort(),
    );
  });

  it('treats an empty string or an empty list as no answer', () => {
    const issues = validateAnswers(schema, 'CONSULTORIA', {
      'parq.heart': false,
      'goals.primary': '',
      'remote.place': [],
    });
    expect(issues.map((i) => i.path)).toEqual(['answers.goals.primary', 'answers.remote.place']);
  });

  it('pruneHiddenAnswers keeps only the visible answers', () => {
    const pruned = pruneHiddenAnswers(schema, 'PRESENCIAL', {
      'parq.heart': false,
      'parq.heart.details': 'texto escondido',
      'goals.primary': 'fat_loss',
      'remote.place': ['gym'],
    });
    expect(pruned).toEqual({ 'parq.heart': false, 'goals.primary': 'fat_loss' });
  });
});

describe('medicalClearanceAlert (RN38)', () => {
  it('is true when a visible medical question is answered true', () => {
    expect(medicalClearanceAlert(schema, 'PRESENCIAL', { 'parq.heart': true })).toBe(true);
    expect(medicalClearanceAlert(schema, 'PRESENCIAL', { 'parq.joint': true })).toBe(true);
  });

  it('is false for "no" answers and for non-medical questions', () => {
    expect(
      medicalClearanceAlert(schema, 'PRESENCIAL', { 'parq.heart': false, 'parq.joint': false }),
    ).toBe(false);
    expect(medicalClearanceAlert(schema, 'PRESENCIAL', { 'goals.primary': 'other' })).toBe(false);
  });

  it('ignores a medical question that is hidden for the modality', () => {
    const withHiddenFlag: TemplateSchema = {
      sections: [
        {
          id: 'r',
          title: 'r',
          showIf: { modality: ['CONSULTORIA'] },
          questions: [
            { id: 'r.q', label: 'q', type: 'BOOLEAN', required: false, medicalFlag: true },
          ],
        },
      ],
    };
    expect(medicalClearanceAlert(withHiddenFlag, 'PRESENCIAL', { 'r.q': true })).toBe(false);
    expect(medicalClearanceAlert(withHiddenFlag, 'CONSULTORIA', { 'r.q': true })).toBe(true);
  });
});

describe('validateTemplateSchema', () => {
  it('accepts the sample schema', () => {
    expect(validateTemplateSchema(schema)).toEqual([]);
  });

  it('rejects a showIf that points to an unknown question or to itself', () => {
    const bad: TemplateSchema = {
      sections: [
        {
          id: 's',
          title: 's',
          showIf: { answer: { questionId: 'nope', equals: [true] } },
          questions: [
            {
              id: 'a',
              label: 'a',
              type: 'BOOLEAN',
              required: false,
              medicalFlag: false,
              showIf: { answer: { questionId: 'a', equals: [true] } },
            },
          ],
        },
      ],
    };
    expect(validateTemplateSchema(bad).map((i) => i.path)).toEqual([
      'sections.0.showIf',
      'sections.0.questions.0.showIf',
    ]);
  });

  it('rejects duplicate ids and choice questions without options', () => {
    const bad: TemplateSchema = {
      sections: [
        {
          id: 's',
          title: 's',
          questions: [
            { id: 'a', label: 'a', type: 'CHOICE', required: false, medicalFlag: false },
            { id: 'a', label: 'a2', type: 'TEXT', required: false, medicalFlag: false },
          ],
        },
      ],
    };
    expect(validateTemplateSchema(bad).map((i) => i.message)).toEqual([
      'Choice questions need options',
      'Duplicate question id',
    ]);
  });
});

describe('expiry rule (RN19)', () => {
  it('expires at the exact instant and after it, and not before', () => {
    const requestedAt = new Date('2026-10-17T10:00:00Z');
    const expiresAt = new Date(requestedAt.getTime() + ANAMNESIS_TTL_MS);
    expect(expiresAt.toISOString()).toBe('2026-10-24T10:00:00.000Z');
    expect(isPastExpiry(expiresAt, new Date(expiresAt.getTime() - 1))).toBe(false);
    expect(isPastExpiry(expiresAt, expiresAt)).toBe(true);
    expect(isPastExpiry(expiresAt, new Date(expiresAt.getTime() + 1))).toBe(true);
  });
});
