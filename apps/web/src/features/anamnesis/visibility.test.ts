import type { TemplateSchema } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import {
  isPastExpiry,
  medicalClearanceAlert,
  pruneHiddenAnswers,
  validateAnswers,
  visibleQuestions,
  visibleQuestionsOf,
  visibleSections,
} from './visibility.ts';

export const sampleSchema: TemplateSchema = {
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
        { id: 'goals.sleep', label: 'Sono', type: 'NUMBER', required: false, medicalFlag: false },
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
          label: 'Equipamentos',
          type: 'TEXT',
          required: false,
          medicalFlag: false,
          showIf: { answer: { questionId: 'remote.place', equals: ['home'] } },
        },
      ],
    },
  ],
};

describe('visibility', () => {
  it('filters sections by the modality recorded on the request', () => {
    expect(visibleSections(sampleSchema, 'PRESENCIAL', {}).map((s) => s.id)).toEqual([
      'parq',
      'goals',
    ]);
    expect(visibleSections(sampleSchema, 'HIBRIDO', {}).map((s) => s.id)).toEqual([
      'parq',
      'goals',
      'remote',
    ]);
  });

  it('shows a follow-up only when the parent answer matches, also for multi-choice parents', () => {
    expect(
      visibleQuestions(sampleSchema, 'PRESENCIAL', { 'parq.heart': false }).map((q) => q.id),
    ).toEqual(['parq.heart', 'goals.primary', 'goals.sleep']);
    expect(
      visibleQuestions(sampleSchema, 'PRESENCIAL', { 'parq.heart': true }).map((q) => q.id),
    ).toContain('parq.heart.details');
    const remote = sampleSchema.sections[2]!;
    expect(
      visibleQuestionsOf(remote, 'CONSULTORIA', { 'remote.place': ['gym'] }).map((q) => q.id),
    ).toEqual(['remote.place']);
    expect(
      visibleQuestionsOf(remote, 'CONSULTORIA', { 'remote.place': ['gym', 'home'] }),
    ).toHaveLength(2);
  });

  it('validates required visible questions and the value types', () => {
    expect(validateAnswers(sampleSchema, 'PRESENCIAL', {})).toEqual([
      { questionId: 'parq.heart', code: 'required' },
      { questionId: 'goals.primary', code: 'required' },
    ]);
    expect(
      validateAnswers(sampleSchema, 'CONSULTORIA', {
        'parq.heart': true,
        'parq.heart.details': '   ',
        'goals.primary': 'nope',
        'goals.sleep': 'sete',
        'remote.place': ['home'],
      }),
    ).toEqual([
      { questionId: 'parq.heart.details', code: 'required' },
      { questionId: 'goals.primary', code: 'type' },
      { questionId: 'goals.sleep', code: 'type' },
    ]);
  });

  it('prunes hidden and blank answers before the submission', () => {
    expect(
      pruneHiddenAnswers(sampleSchema, 'PRESENCIAL', {
        'parq.heart': false,
        'parq.heart.details': 'escondido',
        'goals.primary': 'fat_loss',
        'goals.sleep': '',
        'remote.place': ['gym'],
      }),
    ).toEqual({ 'parq.heart': false, 'goals.primary': 'fat_loss' });
  });

  it('computes the RN38 alert only from visible medical questions', () => {
    expect(medicalClearanceAlert(sampleSchema, 'PRESENCIAL', { 'parq.heart': true })).toBe(true);
    expect(medicalClearanceAlert(sampleSchema, 'PRESENCIAL', { 'parq.heart': false })).toBe(false);
  });

  it('expiry is inclusive at the instant', () => {
    const at = Date.parse('2026-10-24T10:00:00Z');
    expect(isPastExpiry('2026-10-24T10:00:00Z', at - 1)).toBe(false);
    expect(isPastExpiry(at, at)).toBe(true);
  });
});
