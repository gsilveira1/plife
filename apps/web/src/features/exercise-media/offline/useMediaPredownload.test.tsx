import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { noopTelemetry, type Telemetry } from '../../../services/telemetry.ts';
import { expectNoA11yViolations } from '../../../test/axe.ts';
import { imageMedia, variantUrl, videoMedia } from '../fixtures.ts';
import { MEDIA_CACHE_NAME } from './config.ts';
import { FakeCacheStorage } from './fakeCache.ts';
import { OfflineMediaNotice } from './OfflineMediaNotice.tsx';
import type { ConnectionInfo, PlannerSheet } from './planner.ts';
import { useMediaPredownload, type UseMediaPredownloadOptions } from './useMediaPredownload.ts';

const W_A = 'workout-a';
const W_B = 'workout-b';

function sheetOf(media: {
  a: ReturnType<typeof imageMedia>[];
  b: ReturnType<typeof imageMedia>[];
}) {
  return {
    workouts: [
      { id: W_A, order: 0, items: [{ exerciseId: 'a', order: 0 }] },
      { id: W_B, order: 1, items: [{ exerciseId: 'b', order: 0 }] },
    ],
    exercises: [
      { id: 'a', media: media.a },
      { id: 'b', media: media.b },
    ],
  } satisfies PlannerSheet;
}

function Harness(props: UseMediaPredownloadOptions) {
  const { state, downloadAll } = useMediaPredownload(props);
  return <OfflineMediaNotice state={state} onDownloadAll={downloadAll} />;
}

function setup(connection: ConnectionInfo = { supported: true, effectiveType: '4g' }) {
  const storage = new FakeCacheStorage();
  const fetchMock = vi.fn(async () => new Response('bytes', { status: 200 }));
  const telemetry: Telemetry = noopTelemetry();
  const track = vi.spyOn(telemetry, 'trackEvent');
  const deps = { caches: storage.asCacheStorage(), fetch: fetchMock, connection: () => connection };
  return { storage, fetchMock, telemetry, track, deps };
}

async function cachedUrls(storage: FakeCacheStorage): Promise<string[]> {
  return [...(await storage.open(MEDIA_CACHE_NAME)).entries.keys()].sort();
}

describe('useMediaPredownload with OfflineMediaNotice', () => {
  it('downloads the media after the sheet loads online, shows the notice, and reports the telemetry', async () => {
    const { storage, telemetry, track, deps } = setup();
    const sheet = sheetOf({ a: [imageMedia('a')], b: [imageMedia('b')] });
    const { container } = render(
      <Harness sheet={sheet} workoutOfDayId={W_A} online telemetry={telemetry} deps={deps} />,
    );
    expect(await screen.findByText('Mídia pronta para usar offline')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Baixar tudo agora' })).toBeNull();
    expect(await cachedUrls(storage)).toEqual(
      [
        variantUrl('a', 'thumb'),
        variantUrl('a', 'full'),
        variantUrl('b', 'thumb'),
        variantUrl('b', 'full'),
      ].sort(),
    );
    expect(track).toHaveBeenCalledWith(
      'media.predownload',
      expect.objectContaining({
        'media.cache.total': 4,
        'media.cache.downloaded': 4,
        'media.cache.failed': 0,
        'media.cache.bytes': 140_000,
      }),
    );
    // Only allow-listed counters reach the telemetry buffer (RC05).
    const event = telemetry.buffer.find((e) => e.name === 'media.predownload');
    expect(event?.attributes['media.cache.hits']).toBe(0);
    await expectNoA11yViolations(container);
  });

  it('does nothing offline', () => {
    const { fetchMock, telemetry, deps } = setup();
    const sheet = sheetOf({ a: [imageMedia('a')], b: [] });
    render(
      <Harness
        sheet={sheet}
        workoutOfDayId={W_A}
        online={false}
        telemetry={telemetry}
        deps={deps}
      />,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('skips the other videos on a slow connection, then takes them with "Baixar tudo agora"', async () => {
    const { storage, telemetry, deps } = setup({ supported: true, effectiveType: '3g' });
    const sheet = sheetOf({ a: [videoMedia('c')], b: [videoMedia('d')] });
    render(<Harness sheet={sheet} workoutOfDayId={W_A} online telemetry={telemetry} deps={deps} />);
    const button = await screen.findByRole('button', { name: 'Baixar tudo agora' });
    expect(screen.getByText('Parte da mídia baixa só em uma conexão rápida.')).toBeInTheDocument();
    expect(await cachedUrls(storage)).not.toContain(variantUrl('d', 'video'));
    expect(await cachedUrls(storage)).toContain(variantUrl('c', 'video'));
    await userEvent.click(button);
    await waitFor(async () =>
      expect(await cachedUrls(storage)).toContain(variantUrl('d', 'video')),
    );
    expect(await screen.findByText('Mídia pronta para usar offline')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Baixar tudo agora' })).toBeNull();
  });

  it('removes from the cache the media that left the sheet when the active sheet changes', async () => {
    const { storage, telemetry, deps } = setup();
    const first = sheetOf({ a: [imageMedia('a')], b: [imageMedia('b')] });
    const { rerender } = render(
      <Harness sheet={first} workoutOfDayId={W_A} online telemetry={telemetry} deps={deps} />,
    );
    await waitFor(async () => expect(await cachedUrls(storage)).toHaveLength(4));
    const second = sheetOf({ a: [imageMedia('a')], b: [imageMedia('e')] });
    rerender(
      <Harness sheet={second} workoutOfDayId={W_A} online telemetry={telemetry} deps={deps} />,
    );
    await waitFor(async () =>
      expect(await cachedUrls(storage)).toEqual(
        [
          variantUrl('a', 'thumb'),
          variantUrl('a', 'full'),
          variantUrl('e', 'thumb'),
          variantUrl('e', 'full'),
        ].sort(),
      ),
    );
  });

  it('reports the failures and offers "Baixar tudo agora" again', async () => {
    const { telemetry, track, deps } = setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    deps.fetch.mockResolvedValue(new Response(null, { status: 403 }));
    const sheet = sheetOf({ a: [imageMedia('a')], b: [] });
    render(<Harness sheet={sheet} workoutOfDayId={W_A} online telemetry={telemetry} deps={deps} />);
    expect(await screen.findByRole('button', { name: 'Baixar tudo agora' })).toBeInTheDocument();
    expect(track).toHaveBeenCalledWith(
      'media.predownload',
      expect.objectContaining({ 'media.cache.failed': 2 }),
    );
    warn.mockRestore();
  });

  it('shows nothing for a sheet without media', async () => {
    const { telemetry, deps, fetchMock } = setup();
    render(
      <Harness
        sheet={sheetOf({ a: [], b: [] })}
        workoutOfDayId={W_A}
        online
        telemetry={telemetry}
        deps={deps}
      />,
    );
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
