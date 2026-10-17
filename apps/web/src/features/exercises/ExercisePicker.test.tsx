import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app/AppProviders.tsx';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { ExercisePicker } from './ExercisePicker.tsx';
import { EX_PLATFORM, EX_TENANT } from './fixtures.ts';
import { fakeHttp, makeContainer } from './test-utils.tsx';

describe('ExercisePicker', () => {
  it('searches the library and returns the picked exercise', async () => {
    const http = fakeHttp();
    http.get.mockResolvedValue({ items: [EX_PLATFORM, EX_TENANT], nextCursor: null });
    const container = makeContainer(http);
    const onPick = vi.fn();
    const onClose = vi.fn();
    const { container: dom } = render(
      <AppProviders container={container}>
        <ExercisePicker open onClose={onClose} onPick={onPick} />
      </AppProviders>,
    );
    expect(await screen.findByRole('dialog', { hidden: true })).toHaveAccessibleName(
      'Escolher exercício',
    );
    // The picker has no scope chips.
    expect(screen.queryByRole('group', { name: 'Origem', hidden: true })).not.toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Adicionar: Supino reto', hidden: true }),
    );
    expect(onPick).toHaveBeenCalledWith(EX_PLATFORM);
    expect(onClose).toHaveBeenCalled();
    await expectNoA11yViolations(dom);
  });
});
