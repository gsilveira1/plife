import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { UserProfile } from '@personallife/contracts';
import { AppProviders } from '../../app/AppProviders.tsx';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { TRAINER_ID, fakeHttp, makeContainer } from '../exercises/test-utils.tsx';
import { PROFILE_PATH } from './api.ts';
import { NoticeEmailSettings } from './NoticeEmailSettings.tsx';

const PROFILE: UserProfile = {
  id: TRAINER_ID,
  email: 'ana@example.com',
  name: 'Ana',
  mfaEnabled: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  urgentNoticeEmail: true,
};

function setup(profile: UserProfile = PROFILE) {
  const http = fakeHttp();
  http.get.mockResolvedValue(profile);
  http.put.mockImplementation(async (_path: string, body: Partial<UserProfile>) => ({
    ...profile,
    ...body,
  }));
  const container = makeContainer(http);
  const view = render(
    <AppProviders container={container}>
      <NoticeEmailSettings container={container} />
    </AppProviders>,
  );
  return { http, container, view };
}

describe('NoticeEmailSettings (notices plan, step 6)', () => {
  it('shows the switch with its label and its state as text', async () => {
    const { http, view } = setup();
    const toggle = await screen.findByRole('switch', { name: 'Avisos urgentes por e-mail' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Ligado')).toBeVisible();
    expect(screen.getByRole('heading', { level: 2, name: 'Avisos por e-mail' })).toBeVisible();
    expect(toggle).toHaveAccessibleDescription(/5 minutos depois/);
    expect(http.get).toHaveBeenCalledWith(PROFILE_PATH, expect.anything());
    await expectNoA11yViolations(view.container);
  });

  it('a click turns the e-mail off and sends the current name with the value', async () => {
    const { http, container } = setup();
    const toggle = await screen.findByRole('switch', { name: 'Avisos urgentes por e-mail' });
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    expect(http.put).toHaveBeenCalledWith(
      PROFILE_PATH,
      { name: 'Ana', urgentNoticeEmail: false },
      expect.anything(),
    );
    expect(screen.getByText('Desligado')).toBeVisible();
    expect(container.uiStore.getState().toasts.map((t) => t.message)).toContain(
      'Avisos urgentes por e-mail desligados.',
    );
  });

  it('works with the keyboard: Tab to the switch, Space turns it on', async () => {
    const { http } = setup({ ...PROFILE, urgentNoticeEmail: false });
    const toggle = await screen.findByRole('switch', { name: 'Avisos urgentes por e-mail' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.tab();
    expect(toggle).toHaveFocus();
    await userEvent.keyboard(' ');
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(toggle).toHaveFocus();
    expect(http.put).toHaveBeenCalledWith(
      PROFILE_PATH,
      { name: 'Ana', urgentNoticeEmail: true },
      expect.anything(),
    );
  });

  it('a failed save keeps the old value and shows an error toast', async () => {
    const { http, container } = setup();
    http.put.mockRejectedValueOnce(
      new HttpError({ type: 'about:blank', title: 'Erro', status: 500, code: 'INTERNAL' }),
    );
    const toggle = await screen.findByRole('switch', { name: 'Avisos urgentes por e-mail' });
    await userEvent.click(toggle);
    await waitFor(() =>
      expect(container.uiStore.getState().toasts.some((t) => t.kind === 'error')).toBe(true),
    );
    expect(toggle).toHaveAttribute('aria-checked', 'true');
  });

  it('shows an error with a retry when the profile does not load', async () => {
    const http = fakeHttp();
    http.get.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(PROFILE);
    const container = makeContainer(http);
    render(
      <AppProviders container={container}>
        <NoticeEmailSettings container={container} />
      </AppProviders>,
    );
    expect(
      await screen.findByText('Não foi possível carregar as suas preferências.'),
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('switch', { name: 'Avisos urgentes por e-mail' })).toBeVisible();
  });
});
