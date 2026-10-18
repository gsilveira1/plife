import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setContainer, type Container } from '../../services/container.ts';
import { noopTelemetry, type Telemetry } from '../../services/telemetry.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { imageMedia, repdbPair, variantUrl, videoMedia, youtubeMedia } from './fixtures.ts';
import { HowToSheet, type HowToExercise } from './HowToSheet.tsx';
import { ALTERNATE_MS } from './MediaViewer.tsx';
import { resetMediaFailureReports } from './mediaTelemetry.ts';

const originalMatchMedia = window.matchMedia;

function setReducedMotion(reduced: boolean): void {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduced && query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function setOnline(online: boolean): void {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

function exercise(overrides: Partial<HowToExercise> = {}): HowToExercise {
  return {
    id: 'ex-1',
    name: 'Agachamento livre',
    instructions: ['Afaste os pés.', 'Desça até 90 graus.'],
    media: [],
    ...overrides,
  };
}

beforeEach(() => setReducedMotion(false));

afterEach(() => {
  setContainer(null);
  resetMediaFailureReports();
  window.matchMedia = originalMatchMedia;
  setOnline(true);
  vi.useRealTimers();
});

describe('HowToSheet', () => {
  it('shows the media, the steps, the trainer note in focus, and the credit of the platform media', async () => {
    const { container } = render(
      <HowToSheet
        exercise={exercise({
          media: [imageMedia('a', { attribution: 'Exercise data by RepDB (repdb.co)' })],
        })}
        notes="Mantenha a coluna neutra."
        onClose={() => undefined}
      />,
    );
    const sheet = screen.getByRole('dialog', { name: 'Como fazer: Agachamento livre' });
    expect(within(sheet).getByRole('img', { name: 'Agachamento livre' })).toHaveAttribute(
      'src',
      variantUrl('a', 'full'),
    );
    const steps = within(sheet).getByRole('region', { name: 'Passo a passo' });
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Afaste os pés.', 'Desça até 90 graus.']);
    const note = within(sheet).getByRole('region', { name: 'Observação do seu personal' });
    expect(note).toHaveTextContent('Mantenha a coluna neutra.');
    // R-W16: the credit link opens a new window, and its name says so.
    const credit = within(sheet).getByRole('link', {
      name: 'Exercise data by RepDB (repdb.co) (abre em nova janela)',
    });
    expect(credit).toHaveAttribute('href', 'https://repdb.co');
    await expectNoA11yViolations(container);
  });

  it('has no credit and no note when the media is of the trainer and the sheet has no note', () => {
    const { container } = render(
      <HowToSheet exercise={exercise({ media: [imageMedia('a')] })} onClose={() => undefined} />,
    );
    expect(container.querySelector('[data-media-credit]')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Observação do seu personal' })).toBeNull();
  });

  it('alternates the start and end poses every second, and the user can pause the motion', () => {
    vi.useFakeTimers();
    const { container } = render(
      <HowToSheet exercise={exercise({ media: repdbPair('p') })} onClose={() => undefined} />,
    );
    const [start, end] = Array.from(container.querySelectorAll('img'));
    expect(start).toHaveAttribute('alt', 'Agachamento livre, Posição inicial');
    expect(end).toHaveAttribute('alt', 'Agachamento livre, Posição final');
    expect(start).toBeVisible();
    expect(end).not.toBeVisible();
    act(() => vi.advanceTimersByTime(ALTERNATE_MS));
    expect(start).not.toBeVisible();
    expect(end).toBeVisible();
    act(() => vi.advanceTimersByTime(ALTERNATE_MS));
    expect(start).toBeVisible();
    act(() => screen.getByRole('button', { name: 'Pausar animação' }).click());
    act(() => vi.advanceTimersByTime(ALTERNATE_MS * 3));
    expect(start).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retomar animação' })).toBeInTheDocument();
  });

  it('with reduced motion: no alternation, and the video does not play by itself (poster and play button)', async () => {
    setReducedMotion(true);
    const play = vi.fn().mockResolvedValue(undefined);
    const spy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);
    const { container, rerender } = render(
      <HowToSheet exercise={exercise({ media: repdbPair('p') })} onClose={() => undefined} />,
    );
    expect(container.querySelector('[data-media-alternating]')).toBeNull();
    expect(screen.getByRole('img', { name: 'Agachamento livre, Posição inicial' })).toBeVisible();
    expect(screen.getByRole('img', { name: 'Agachamento livre, Posição final' })).toBeVisible();

    rerender(
      <HowToSheet
        exercise={exercise({ id: 'ex-2', media: [videoMedia('v')] })}
        onClose={() => undefined}
      />,
    );
    const video = container.querySelector('video')!;
    expect(video.autoplay).toBe(false);
    expect(video).toHaveAttribute('poster', variantUrl('v', 'poster'));
    expect(video).toHaveAttribute('muted');
    expect(video).toHaveAttribute('playsinline');
    await userEvent.click(screen.getByRole('button', { name: 'Reproduzir vídeo' }));
    expect(play).toHaveBeenCalled();
    expect(video).toHaveAttribute('controls');
    spy.mockRestore();
  });

  it('plays the video muted, in a loop, inline, and by itself without reduced motion', () => {
    const { container } = render(
      <HowToSheet exercise={exercise({ media: [videoMedia('v')] })} onClose={() => undefined} />,
    );
    const video = container.querySelector('video')!;
    expect(video.autoplay).toBe(true);
    expect(video.loop).toBe(true);
    expect(video.muted).toBe(true);
    expect(video).toHaveAttribute('playsinline');
    expect(video).toHaveAttribute('src', variantUrl('v', 'video'));
  });

  it('gives the playing video a visible pause control and a play control after a pause (R-W1, WCAG 2.2.2)', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const { container } = render(
      <HowToSheet exercise={exercise({ media: [videoMedia('v')] })} onClose={() => undefined} />,
    );
    const video = container.querySelector('video')!;
    await waitFor(() => expect(play).toHaveBeenCalled());
    fireEvent.play(video);
    const pauseButton = screen.getByRole('button', { name: 'Pausar vídeo' });
    expect(pauseButton).toBeVisible();
    await userEvent.click(pauseButton);
    expect(pause).toHaveBeenCalled();
    fireEvent.pause(video);
    play.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Reproduzir vídeo' }));
    expect(play).toHaveBeenCalled();
    expect(video.loop).toBe(true);
    expect(video.muted).toBe(true);
    expect(video).toHaveAttribute('playsinline');
    await expectNoA11yViolations(container);
    play.mockRestore();
    pause.mockRestore();
  });

  it('shows a play control when the browser blocks the autoplay (R-W1)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValueOnce(new DOMException('blocked', 'NotAllowedError'))
      .mockResolvedValue(undefined);
    const { container } = render(
      <HowToSheet exercise={exercise({ media: [videoMedia('v')] })} onClose={() => undefined} />,
    );
    const start = await screen.findByRole('button', { name: 'Reproduzir vídeo' });
    expect(screen.queryByRole('button', { name: 'Pausar vídeo' })).toBeNull();
    await userEvent.click(start);
    expect(play).toHaveBeenCalledTimes(2);
    fireEvent.play(container.querySelector('video')!);
    expect(screen.getByRole('button', { name: 'Pausar vídeo' })).toBeInTheDocument();
    play.mockRestore();
    warn.mockRestore();
  });

  describe('fallback when the media does not load (R-W3, section 15.5)', () => {
    function withTelemetry(): Telemetry {
      const telemetry = noopTelemetry();
      setContainer({ telemetry } as unknown as Container);
      return telemetry;
    }
    const failures = (telemetry: Telemetry) =>
      telemetry.buffer.filter((event) => event.name === 'media.load_failed');

    it('shows the muscle icon and a short text for an image, keeps the steps, and reports it one time', () => {
      const telemetry = withTelemetry();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      act(() => setOnline(false));
      const { container } = render(
        <HowToSheet
          exercise={exercise({ media: [imageMedia('a')], primaryMuscles: ['QUADRICEPS'] })}
          onClose={() => undefined}
        />,
      );
      const img = screen.getByRole('img', { name: 'Agachamento livre' });
      fireEvent.error(img);
      expect(screen.queryByRole('img', { name: 'Agachamento livre' })).toBeNull();
      const fallback = container.querySelector('[data-media-fallback]')!;
      expect(fallback).toHaveTextContent('Mídia indisponível sem internet.');
      expect(fallback.querySelector('svg')).toHaveAttribute('data-region', 'lower');
      expect(screen.getByRole('region', { name: 'Passo a passo' })).toBeInTheDocument();
      expect(failures(telemetry)).toHaveLength(1);
      expect(failures(telemetry)[0]?.attributes).toEqual(
        expect.objectContaining({ 'media.kind': 'IMAGE', 'media.role': 'full' }),
      );
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
    });

    it('shows the fallback for the start and end poses when one image does not load', () => {
      withTelemetry();
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { container } = render(
        <HowToSheet exercise={exercise({ media: repdbPair('p') })} onClose={() => undefined} />,
      );
      fireEvent.error(container.querySelectorAll('img')[1]!);
      expect(container.querySelector('[data-media-alternating] img')).toBeNull();
      expect(container.querySelector('[data-media-fallback]')).toHaveTextContent(
        'Não foi possível carregar a mídia.',
      );
    });

    it('shows the fallback when the video does not load', () => {
      const telemetry = withTelemetry();
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { container } = render(
        <HowToSheet exercise={exercise({ media: [videoMedia('v')] })} onClose={() => undefined} />,
      );
      fireEvent.error(container.querySelector('video')!);
      expect(container.querySelector('video')).toBeNull();
      expect(container.querySelector('[data-media-fallback]')).toBeInTheDocument();
      expect(failures(telemetry)[0]?.attributes).toEqual(
        expect.objectContaining({ 'media.kind': 'VIDEO', 'media.role': 'video' }),
      );
    });

    it('removes a poster that does not load and shows the icon behind the video', () => {
      const telemetry = withTelemetry();
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      setReducedMotion(true);
      const { container } = render(
        <HowToSheet exercise={exercise({ media: [videoMedia('v')] })} onClose={() => undefined} />,
      );
      fireEvent.error(container.querySelector('img[data-poster-probe]')!);
      const video = container.querySelector('video')!;
      expect(video).not.toHaveAttribute('poster');
      expect(container.querySelector('[data-poster-fallback] svg')).toBeInTheDocument();
      // The video can still play: the play button stays.
      expect(screen.getByRole('button', { name: 'Reproduzir vídeo' })).toBeInTheDocument();
      expect(failures(telemetry)[0]?.attributes).toEqual(
        expect.objectContaining({ 'media.kind': 'VIDEO', 'media.role': 'poster' }),
      );
    });

    it('shows the fallback when a poster-only video item does not load', () => {
      withTelemetry();
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const item = videoMedia('v');
      const posterOnly = { ...item, variants: { poster: item.variants!.poster! } };
      const { container } = render(
        <HowToSheet exercise={exercise({ media: [posterOnly] })} onClose={() => undefined} />,
      );
      fireEvent.error(screen.getByRole('img', { name: 'Agachamento livre' }));
      expect(container.querySelector('[data-media-fallback]')).toBeInTheDocument();
    });
  });

  it('moves between the images of the carousel with the buttons', async () => {
    render(
      <HowToSheet
        exercise={exercise({
          media: [imageMedia('a', { position: 0 }), imageMedia('b', { position: 1 })],
        })}
        onClose={() => undefined}
      />,
    );
    expect(screen.getByText('1 de 2', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mídia anterior' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Próxima mídia' }));
    expect(screen.getByText('2 de 2', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Próxima mídia' })).toBeDisabled();
  });

  it('plays YouTube through youtube-nocookie.com online, and shows the thumbnail and a notice offline', () => {
    const { container, rerender } = render(
      <HowToSheet
        exercise={exercise({ media: [youtubeMedia('dQw4w9WgXcQ')] })}
        onClose={() => undefined}
      />,
    );
    const frame = container.querySelector('iframe')!;
    expect(frame).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(frame).toHaveAttribute('title', 'Agachamento livre');
    act(() => setOnline(false));
    rerender(
      <HowToSheet
        exercise={exercise({ media: [youtubeMedia('dQw4w9WgXcQ')] })}
        onClose={() => undefined}
      />,
    );
    expect(container.querySelector('iframe')).toBeNull();
    expect(screen.getByText('Precisa de internet para ver este vídeo')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Agachamento livre' })).toHaveAttribute(
      'src',
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    );
  });

  it('sandboxes the YouTube player and limits its permissions (R-S4)', () => {
    const { container } = render(
      <HowToSheet
        exercise={exercise({ media: [youtubeMedia('dQw4w9WgXcQ')] })}
        onClose={() => undefined}
      />,
    );
    const frame = container.querySelector('iframe')!;
    expect(frame.getAttribute('sandbox')?.split(' ').sort()).toEqual(
      ['allow-presentation', 'allow-same-origin', 'allow-scripts'].sort(),
    );
    expect(frame).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    const allow = (frame.getAttribute('allow') ?? '').split(';').map((part) => part.trim());
    expect(allow.sort()).toEqual(['encrypted-media', 'fullscreen', 'picture-in-picture']);
  });

  function SheetHarness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Abrir
        </button>
        <button type="button">Marcar série 1 como feita</button>
        <HowToSheet
          exercise={
            open
              ? exercise({
                  media: [imageMedia('a', { position: 0 }), imageMedia('b', { position: 1 })],
                })
              : null
          }
          onClose={() => setOpen(false)}
        />
        <button type="button">Pular descanso</button>
      </>
    );
  }

  it('moves the focus into the sheet, does not trap Tab, closes on Escape, and gives the focus back (R-W2)', async () => {
    render(<SheetHarness />);
    const opener = screen.getByRole('button', { name: 'Abrir' });
    await userEvent.click(opener);
    const close = screen.getByRole('button', { name: 'Fechar janela' });
    expect(close).toHaveFocus();
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'false');
    // Non-modal (section 15.4): Tab leaves the sheet, so a keyboard user can mark a set with it open.
    await userEvent.tab({ shift: true });
    const setButton = screen.getByRole('button', { name: 'Marcar série 1 como feita' });
    expect(setButton).toHaveFocus();
    await userEvent.click(close);
    await userEvent.click(opener);
    // The close button, then "Próxima mídia" ("Mídia anterior" is disabled), then the page after the sheet.
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Pular descanso' })).toHaveFocus();
    // Escape on a control of the page that is not the opener does not close the sheet.
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    // Escape inside the sheet closes it, and the focus goes back to the opener.
    screen.getByRole('button', { name: 'Próxima mídia' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('closes on Escape when the focus is on the opener (R-W2)', async () => {
    render(<SheetHarness />);
    const opener = screen.getByRole('button', { name: 'Abrir' });
    await userEvent.click(opener);
    opener.focus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('adds a scroll padding at the bottom of the page while the sheet is open (R-W2, WCAG 2.4.11)', async () => {
    render(<SheetHarness />);
    const root = document.documentElement;
    expect(root.style.scrollPaddingBottom).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(root.style.scrollPaddingBottom).toBe('60dvh');
    await userEvent.click(screen.getByRole('button', { name: 'Fechar janela' }));
    expect(root.style.scrollPaddingBottom).toBe('');
  });
});
