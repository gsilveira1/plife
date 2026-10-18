import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { noopTelemetry } from '../../services/telemetry.ts';
import { requestPersistentStorage } from './install.ts';
import { usePersistAfterInstall } from './usePersistAfterInstall.ts';

describe('requestPersistentStorage', () => {
  it('asks the browser to keep the storage', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    const persisted = vi.fn().mockResolvedValue(false);
    await expect(requestPersistentStorage({ persist, persisted })).resolves.toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('does not ask again when the storage is already persistent', async () => {
    const persist = vi.fn();
    await expect(
      requestPersistentStorage({ persist, persisted: vi.fn().mockResolvedValue(true) }),
    ).resolves.toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it('gives null without the Storage API', async () => {
    await expect(requestPersistentStorage(undefined)).resolves.toBeNull();
  });
});

describe('usePersistAfterInstall', () => {
  it('asks for persistent storage when the browser fires appinstalled and reports it', async () => {
    const telemetry = noopTelemetry();
    const track = vi.spyOn(telemetry, 'trackEvent');
    const request = vi.fn().mockResolvedValue(true);
    renderHook(() => usePersistAfterInstall(telemetry, request));
    expect(request).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('appinstalled'));
    await vi.waitFor(() =>
      expect(track).toHaveBeenCalledWith('media.cache.persist', { 'media.cache.persisted': true }),
    );
  });

  it('asks at once when the page runs as the installed app', () => {
    const original = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof matchMedia;
    const request = vi.fn().mockResolvedValue(true);
    renderHook(() => usePersistAfterInstall(noopTelemetry(), request));
    expect(request).toHaveBeenCalledTimes(1);
    window.matchMedia = original;
  });
});
