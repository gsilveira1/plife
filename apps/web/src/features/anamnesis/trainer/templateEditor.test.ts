import type { AnamnesisTemplate } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { sampleSchema } from '../visibility.test.ts';
import {
  move,
  parseOptions,
  slug,
  toEditable,
  toSchema,
  validateEditable,
} from './templateEditor.ts';

const template: AnamnesisTemplate = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f80',
  tenantId: null,
  name: 'Padrão',
  version: 1,
  schema: sampleSchema,
  createdAt: '2026-10-17T00:00:00.000Z',
};

describe('templateEditor', () => {
  it('round-trips a template through the editable model', () => {
    const editable = toEditable(template);
    expect(editable.sections[2]?.modalities).toEqual(['CONSULTORIA', 'HIBRIDO']);
    expect(editable.sections[1]?.questions[0]?.optionsText).toBe('fat_loss|Emagrecer\nother|Outro');
    expect(validateEditable(editable)).toEqual([]);
    expect(toSchema(editable)).toEqual(sampleSchema);
  });

  it('reports the empty name, titles, labels, and options', () => {
    const editable = toEditable(template);
    editable.name = ' ';
    editable.sections[0]!.title = '';
    editable.sections[1]!.questions[0]!.optionsText = '';
    editable.sections[1]!.questions[1]!.label = '';
    expect(validateEditable(editable).map((i) => i.code)).toEqual([
      'name',
      'sectionTitle',
      'questionOptions',
      'questionLabel',
    ]);
  });

  it('parses options, builds ids, and moves items', () => {
    expect(parseOptions('a|Letra A\n Só rótulo \n\nb')).toEqual([
      { value: 'a', label: 'Letra A' },
      { value: 'so_rotulo', label: 'Só rótulo' },
      { value: 'b', label: 'b' },
    ]);
    expect(slug('Dor no Peito?')).toBe('dor_no_peito');
    expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(move([1, 2, 3], 2, 3)).toEqual([1, 2, 3]);
  });
});
