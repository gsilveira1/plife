import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MuscleIcon } from './MuscleIcon.tsx';

describe('MuscleIcon', () => {
  it('draws the other body parts with the border token, which has 3:1 contrast with primary (R-W12)', () => {
    const { container } = render(<MuscleIcon primaryMuscles={['QUADRICEPS']} />);
    const parts = Array.from(container.querySelectorAll('circle, rect'));
    const on = parts.filter((part) => part.classList.contains('fill-primary'));
    const off = parts.filter((part) => !part.classList.contains('fill-primary'));
    expect(on).toHaveLength(2);
    expect(off.length).toBeGreaterThan(0);
    for (const part of off) {
      expect(part).toHaveClass('fill-border');
      expect(part).not.toHaveClass('fill-border-strong');
    }
  });
});
