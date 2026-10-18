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
    expect(
      await screen.findByText('Mídia pronta para usar offline', { selector: '[role="status"]' }),
    ).toBeInTheDocument();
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
    // R-W7: the status region is mounted and empty before its first message.
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('skips the other videos on a slow connection, then takes them with "Baixar tudo agora"', async () => {
    const { storage, telemetry, deps } = setup({ supported: true, effectiveType: '3g' });
    const sheet = sheetOf({ a: [videoMedia('c')], b: [videoMedia('d')] });
    render(<Harness sheet={sheet} workoutOfDayId={W_A} online telemetry={telemetry} deps={deps} />);
    const button = await screen.findByRole('button', { name: 'Baixar tudo agora' });
    expect(
      screen.getByText(
        'Os vídeos dos outros treinos baixam só numa conexão rápida e sem limite de dados.',
      ),
    ).toBeInTheDocument();
    expect(await cachedUrls(storage)).not.toContain(variantUrl('d', 'video'));
    expect(await cachedUrls(storage)).toContain(variantUrl('c', 'video'));
    await userEvent.click(button);
    await waitFor(async () =>
      expect(await cachedUrls(storage)).toContain(variantUrl('d', 'video')),
    );
    expect(
      await screen.findByText('Mídia pronta para usar offline', { selector: '[role="status"]' }),
    ).toBeInTheDocument();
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

  it('starts a new run on each press of "Baixar tudo agora" (R-W6)', async () => {
    const { telemetry, track, deps } = setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    deps.fetch.mockImplementation(async () => new Response(null, { status: 503 }));
    const sheet = sheetOf({ a: [imageMedia('a')], b: [] });
    render(<Harness sheet={sheet} workoutOfDayId={W_A} online telemetry={telemetry} deps={deps} />);
    const runs = () => track.mock.calls.filter(([name]) => name === 'media.predownload').length;
    await waitFor(() => expect(runs()).toBe(1));
    for (const expected of [2, 3]) {
      await userEvent.click(await screen.findByRole('button', { name: 'Baixar tudo agora' }));
      await waitFor(() => expect(runs()).toBe(expected));
    }
    expect(deps.fetch).toHaveBeenCalledTimes(6);
    warn.mockRestore();
  });

  it('gives the cause of a slow connection (R-W6)', async () => {
    const { telemetry, deps } = setup({ supported: true, effectiveType: '3g' });
    const sheet = sheetOf({ a: [videoMedia('c')], b: [videoMedia('d')] });
    render(<Harness sheet={sheet} workoutOfDayId={W_A} online telemetry={telemetry} deps={deps} />);
    expect(
      await screen.findByText(
        'Os vídeos dos outros treinos baixam só numa conexão rápida e sem limite de dados.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/não baixaram/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Baixar tudo agora' })).toBeInTheDocument();
  });

  it('gives the cause of a failed download (R-W6)', async () => {
    const { telemetry, deps } = setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    deps.fetch.mockImplementation(async () => new Response(null, { status: 503 }));
    render(
      <Harness
        sheet={sheetOf({ a: [imageMedia('a')], b: [] })}
        workoutOfDayId={W_A}
        online
        telemetry={telemetry}
        deps={deps}
      />,
    );
    expect(
      await screen.findByText('Alguns arquivos não baixaram. Tente de novo com internet.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/conexão rápida/)).toBeNull();
    warn.mockRestore();
  });

  it('gives the cause of a full device storage (R-W6)', async () => {
    const { storage, telemetry, deps } = setup();
    (await storage.open(MEDIA_CACHE_NAME)).putError = new DOMException(
      'full',
      'QuotaExceededError',
    );
    render(
      <Harness
        sheet={sheetOf({ a: [imageMedia('a')], b: [] })}
        workoutOfDayId={W_A}
        online
        telemetry={telemetry}
        deps={deps}
      />,
    );
    expect(
      await screen.findByText(
        'O aparelho está sem espaço para guardar a mídia. Libere espaço e tente de novo.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Baixar tudo agora' })).toBeInTheDocument();
  });

  it('gives the cause of the 300 MB limit and hides the button that cannot help (R-W6)', async () => {
    const { telemetry, deps } = setup();
    const sheet = sheetOf({ a: [videoMedia('c', {}, 400 * 1024 * 1024)], b: [] });
    render(<Harness sheet={sheet} workoutOfDayId={W_A} online telemetry={telemetry} deps={deps} />);
    expect(
      await screen.findByText(
        'A mídia da ficha passa do limite de 300 MB do modo offline. Uma parte fica só online.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Baixar tudo agora' })).toBeNull();
  });

  it('announces only the start and the end of the run, not each file (R-W7)', async () => {
    const { telemetry, deps } = setup();
    // Each download waits until the test releases it, so each progress step renders.
    const pending: Array<() => void> = [];
    deps.fetch.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          pending.push(() => resolve(new Response('bytes', { status: 200 })));
        }),
    );
    const sheet = sheetOf({ a: [imageMedia('a')], b: [imageMedia('b')] });
    render(<Harness sheet={sheet} workoutOfDayId={W_A} online telemetry={telemetry} deps={deps} />);
    const region = screen.getByRole('status');
    const messages: string[] = [];
    const observer = new MutationObserver(() => {
      const text = region.textContent ?? '';
      if (text && messages.at(-1) !== text) messages.push(text);
    });
    observer.observe(region, { childList: true, subtree: true, characterData: true });
    for (let done = 1; done <= 4; done += 1) {
      await waitFor(() => expect(pending.length).toBeGreaterThan(0));
      pending.shift()!();
      if (done < 4) await screen.findByText(`Baixando mídia para usar offline: ${done} de 4`);
    }
    await screen.findByText('Mídia pronta para usar offline', { selector: '[role="status"]' });
    observer.disconnect();
    expect(messages).toEqual([
      'Baixando a mídia para usar offline.',
      'Mídia pronta para usar offline',
    ]);
  });

  it('shows the file counter outside the status region (R-W7)', async () => {
    const { telemetry, deps } = setup();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    deps.fetch.mockImplementation(async () => {
      await gate;
      return new Response('bytes', { status: 200 });
    });
    const sheet = sheetOf({ a: [imageMedia('a')], b: [] });
    render(<Harness sheet={sheet} workoutOfDayId={W_A} online telemetry={telemetry} deps={deps} />);
    const counter = await screen.findByText('Baixando mídia para usar offline: 0 de 2');
    expect(counter.closest('[role="status"]')).toBeNull();
    expect(counter.closest('[aria-live]')).toBeNull();
    release();
    await screen.findByText('Mídia pronta para usar offline', { selector: '[role="status"]' });
  });

  it('empties the media cache when the client has no active sheet, online only (R-A16)', async () => {
    const { storage, telemetry, deps } = setup();
    const cache = await storage.open(MEDIA_CACHE_NAME);
    cache.entries.set(variantUrl('a', 'thumb'), new Response('old'));
    // Unknown (the sheet is loading): the cache stays.
    const { rerender } = render(
      <Harness sheet={undefined} workoutOfDayId={null} online telemetry={telemetry} deps={deps} />,
    );
    rerender(
      <Harness
        sheet={null}
        workoutOfDayId={null}
        online={false}
        telemetry={telemetry}
        deps={deps}
      />,
    );
    await Promise.resolve();
    expect(await cachedUrls(storage)).toEqual([variantUrl('a', 'thumb')]);
    // The server says that there is no active sheet: the media of the old sheet goes away.
    rerender(
      <Harness sheet={null} workoutOfDayId={null} online telemetry={telemetry} deps={deps} />,
    );
    await waitFor(async () => expect(await cachedUrls(storage)).toEqual([]));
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
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
