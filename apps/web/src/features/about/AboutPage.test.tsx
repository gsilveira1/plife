import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { AboutPage } from './AboutPage.tsx';

describe('AboutPage', () => {
  it('shows the mandatory RepDB credit with a visible link (section 8.3, license term 2)', async () => {
    const { container } = render(<AboutPage version="1.2.3" />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Sobre o PersonalLife' }),
    ).toBeInTheDocument();
    const credit = screen.getByRole('link', { name: 'Exercise data by RepDB (repdb.co)' });
    expect(credit).toHaveAttribute('href', 'https://repdb.co');
    expect(credit).toBeVisible();
    expect(screen.getByText('Versão 1.2.3')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
