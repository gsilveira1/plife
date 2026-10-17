import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PinInput } from './PinInput.tsx';
import { expectNoA11yViolations } from '../test/axe.ts';

function Harness({ onComplete, error }: { onComplete?: (v: string) => void; error?: string }) {
  const [value, setValue] = useState('');
  return (
    <>
      <PinInput value={value} onChange={setValue} onComplete={onComplete} error={error} />
      <output data-testid="value">{value}</output>
    </>
  );
}

describe('PinInput', () => {
  it('renders six masked numeric boxes with labels', async () => {
    const { container } = render(<Harness />);
    const boxes = screen.getAllByLabelText(/Dígito \d de 6/);
    expect(boxes).toHaveLength(6);
    for (const box of boxes) {
      expect(box).toHaveAttribute('type', 'password');
      expect(box).toHaveAttribute('inputmode', 'numeric');
    }
    await expectNoA11yViolations(container);
  });

  it('advances the focus and calls onComplete at the sixth digit', async () => {
    const onComplete = vi.fn();
    render(<Harness onComplete={onComplete} />);
    const boxes = screen.getAllByLabelText(/Dígito \d de 6/);
    await userEvent.click(boxes[0]!);
    await userEvent.keyboard('123456');
    expect(screen.getByTestId('value')).toHaveTextContent('123456');
    expect(onComplete).toHaveBeenCalledWith('123456');
  });

  it('ignores letters', async () => {
    render(<Harness />);
    const boxes = screen.getAllByLabelText(/Dígito \d de 6/);
    await userEvent.click(boxes[0]!);
    await userEvent.keyboard('a1b');
    expect(screen.getByTestId('value')).toHaveTextContent('1');
  });

  it('removes the previous digit on backspace in an empty box', async () => {
    render(<Harness />);
    const boxes = screen.getAllByLabelText(/Dígito \d de 6/);
    await userEvent.click(boxes[0]!);
    await userEvent.keyboard('12');
    expect(boxes[2]).toHaveFocus();
    await userEvent.keyboard('{Backspace}');
    expect(screen.getByTestId('value')).toHaveTextContent('1');
    expect(boxes[1]).toHaveFocus();
  });

  it('fills every box from a paste', async () => {
    const onComplete = vi.fn();
    render(<Harness onComplete={onComplete} />);
    const boxes = screen.getAllByLabelText(/Dígito \d de 6/);
    await userEvent.click(boxes[0]!);
    await userEvent.paste('65 43 21');
    expect(screen.getByTestId('value')).toHaveTextContent('654321');
    expect(onComplete).toHaveBeenCalledWith('654321');
  });

  it('shows the error with role alert', async () => {
    const { container } = render(<Harness error="PIN incorreto." />);
    expect(screen.getByRole('alert')).toHaveTextContent('PIN incorreto.');
    expect(screen.getAllByLabelText(/Dígito/)[0]).toBeInvalid();
    await expectNoA11yViolations(container);
  });
});
