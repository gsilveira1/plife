import { describe, expect, it } from 'vitest';
import { nextEffort } from './SessionScreen.tsx';

describe('nextEffort', () => {
  it('moves with the arrow keys and wraps at the ends', () => {
    expect(nextEffort(null, 'ArrowRight')).toBe(1);
    expect(nextEffort(5, 'ArrowDown')).toBe(6);
    expect(nextEffort(10, 'ArrowRight')).toBe(1);
    expect(nextEffort(5, 'ArrowLeft')).toBe(4);
    expect(nextEffort(1, 'ArrowUp')).toBe(10);
  });

  it('jumps with Home and End and ignores other keys', () => {
    expect(nextEffort(5, 'Home')).toBe(1);
    expect(nextEffort(5, 'End')).toBe(10);
    expect(nextEffort(5, 'Tab')).toBeNull();
  });
});
