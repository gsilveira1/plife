import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { InstallHint } from './InstallHint.tsx';
import { detectPlatform, INSTALL_DISMISS_PREFIX, wasInstallDismissed } from './install.ts';

const TOKEN = 'i'.repeat(43);

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('install detection', () => {
  it('detects iOS and Android from the user agent', () => {
    expect(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('ios');
    expect(detectPlatform('Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe('android');
    expect(detectPlatform('Mozilla/5.0 (X11; Linux x86_64)')).toBe('other');
  });

  it('reads a storage failure as "not dismissed" and logs it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = {
      getItem: () => {
        throw new Error('blocked');
      },
    };
    expect(wasInstallDismissed(TOKEN, storage)).toBe(false);
    expect(warn).toHaveBeenCalled();
  });
});

describe('InstallHint', () => {
  it('shows the iOS steps and hides itself for this link after a dismiss', async () => {
    const { container, unmount } = render(<InstallHint token={TOKEN} platform="ios" />);
    expect(screen.getByRole('complementary')).toBeInTheDocument();
    await expectNoA11yViolations(container);
    await userEvent.click(screen.getByRole('button', { name: 'Agora não' }));
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(localStorage.getItem(`${INSTALL_DISMISS_PREFIX}${TOKEN}`)).toBe('1');
    unmount();
    render(<InstallHint token={TOKEN} platform="ios" />);
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  it('offers the native prompt on Android after beforeinstallprompt', async () => {
    render(<InstallHint token={TOKEN} platform="android" />);
    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(2);
    await userEvent.click(buttons[0]!);
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
