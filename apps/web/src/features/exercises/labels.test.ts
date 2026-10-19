import { BodyPart } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { bodyPartLabel, bodyPartOptions } from './labels.ts';

describe('body part labels (patch 2, section 8.3)', () => {
  it('gives each of the nine RepDB body parts a pt-BR label', () => {
    expect(bodyPartOptions()).toEqual([
      { value: 'CORE', label: 'Abdômen e lombar' },
      { value: 'FULL_BODY', label: 'Corpo inteiro' },
      { value: 'BACK', label: 'Costas' },
      { value: 'CHEST', label: 'Peito' },
      { value: 'SHOULDERS', label: 'Ombros' },
      { value: 'UPPER_ARMS', label: 'Braços' },
      { value: 'LOWER_ARMS', label: 'Antebraços' },
      { value: 'UPPER_LEGS', label: 'Pernas (coxas)' },
      { value: 'LOWER_LEGS', label: 'Pernas (panturrilhas)' },
    ]);
    expect(bodyPartOptions().map((o) => o.value)).toEqual(BodyPart.options);
  });

  it('shows "Não informado" for an exercise without a body part', () => {
    expect(bodyPartLabel(null)).toBe('Não informado');
  });
});
