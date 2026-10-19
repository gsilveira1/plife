import type { ExerciseMedia, ExerciseMediaListResponse } from '@personallife/contracts';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app/AppProviders.tsx';
import type { Container } from '../../services/container.ts';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { fakeHttp, makeContainer, type FakeHttp } from '../exercises/test-utils.tsx';
import { platformMediaApi, tenantMediaApi, type ExerciseMediaApi } from './api.ts';
import { EXERCISE_ID, imageMedia, trainerMedia, videoMedia, youtubeMedia } from './fixtures.ts';
import { MediaManager, type MediaManagerProps } from './MediaManager.tsx';

const MIB = 1024 * 1024;
const BASE = `/v1/exercises/${EXERCISE_ID}/media`;

const uploadTarget = {
  mediaId: '00000000-0000-4000-8000-0000000000aa',
  uploadUrl: 'https://raw.test/upload?sig=s',
  headers: { 'content-type': 'image/jpeg' },
  expiresAt: '2026-10-18T13:00:00.000Z',
};

let http: FakeHttp;
let container: Container;
let lists: ExerciseMediaListResponse[];

function listOf(
  tenant: ExerciseMedia[],
  platform: ExerciseMedia[] = [],
): ExerciseMediaListResponse {
  return {
    tenant,
    platform,
    visibleOwner: tenant.some((m) => m.status === 'READY')
      ? 'TENANT'
      : platform.length
        ? 'PLATFORM'
        : null,
  };
}

/** Each list read returns the next scripted response; the last one repeats. */
function scriptGets() {
  let reads = 0;
  http.get.mockImplementation(async (path: string) => {
    if (path === '/v1/tenant/storage')
      return { usedBytes: 50 * MIB, limitBytes: 200 * MIB, plan: 'FREE' };
    if (path.endsWith('/media')) {
      const list = lists[Math.min(reads, lists.length - 1)];
      reads += 1;
      return list;
    }
    throw new Error(`unexpected GET ${path}`);
  });
}

function fakeXhr(status = 200) {
  const xhr = {
    open: vi.fn(),
    setRequestHeader: vi.fn(),
    send: vi.fn(),
    upload: { onprogress: null as ((e: ProgressEvent) => void) | null },
    onload: null as (() => void) | null,
    onerror: null as (() => void) | null,
    onabort: null as (() => void) | null,
    status,
  };
  xhr.send.mockImplementation(() => {
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 } as ProgressEvent);
    xhr.onload?.();
  });
  return xhr;
}

function renderManager(props: Partial<MediaManagerProps> & { api?: ExerciseMediaApi } = {}) {
  const xhr = fakeXhr();
  const view = render(
    <AppProviders container={container}>
      <MediaManager
        api={props.api ?? tenantMediaApi(container.http)}
        exerciseId={EXERCISE_ID}
        exerciseName="Agachamento na caixa"
        isPlatformExercise={false}
        canWrite
        pollMs={20}
        uploadDeps={{
          xhr: () => xhr as unknown as XMLHttpRequest,
          probeDuration: async () => 20,
        }}
        {...props}
      />
    </AppProviders>,
  );
  return { ...view, xhr };
}

function file(name: string, type: string, size: number): File {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
}

const fileInput = () => screen.getByLabelText('Escolher arquivo');
const rights = () =>
  screen.getByRole('checkbox', { name: /Declaro que tenho o direito de usar esta mídia/ });

beforeEach(() => {
  http = fakeHttp();
  container = makeContainer(http, ['exercise:read', 'exercise:write', 'exercise-media:write']);
  lists = [listOf([])];
  scriptGets();
});

describe('MediaManager: list and status', () => {
  it('shows each item with its status, the pt-BR reason of a failure, and the storage use', async () => {
    lists = [
      listOf([
        trainerMedia(imageMedia('a', { position: 0, caption: 'Posição inicial' })),
        trainerMedia(videoMedia('v', { position: 1 }), {
          status: 'FAILED',
          variants: null,
          failReason: 'TOO_LONG',
        }),
      ]),
    ];
    scriptGets();
    const { container: dom } = renderManager();
    const list = await screen.findByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Mídia 1: Imagem');
    expect(items[0]).toHaveTextContent('Posição inicial');
    expect(items[0]).toHaveTextContent('Pronta');
    expect(items[1]).toHaveTextContent('Falhou');
    expect(items[1]).toHaveTextContent('O vídeo é mais longo que 60 segundos.');
    expect(screen.getByText('2 de 6 mídias')).toBeInTheDocument();
    expect(await screen.findByText('50 MB de 200 MB usados')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Armazenamento do plano' })).toHaveAttribute(
      'aria-valuenow',
      '25',
    );
    await expectNoA11yViolations(dom);
  });

  it('polls while an item is processed and stops when it is READY', async () => {
    const processing = trainerMedia(imageMedia('a'), { status: 'PROCESSING', variants: null });
    lists = [
      listOf([processing]),
      listOf([processing]),
      listOf([{ ...processing, ...trainerMedia(imageMedia('a')), id: processing.id }]),
    ];
    scriptGets();
    renderManager();
    expect(await screen.findByText('Processando…')).toBeInTheDocument();
    expect(await screen.findByText('Pronta', {}, { timeout: 2000 })).toBeInTheDocument();
    const reads = http.get.mock.calls.filter(([path]) => String(path).endsWith('/media')).length;
    await new Promise((resolve) => setTimeout(resolve, 100));
    const after = http.get.mock.calls.filter(([path]) => String(path).endsWith('/media')).length;
    expect(after).toBe(reads);
  });

  it('announces the change of an item to "Pronta" or "Falhou" one time in a polite region (R-W5)', async () => {
    const image = trainerMedia(imageMedia('a', { position: 0 }));
    const video = trainerMedia(videoMedia('v', { position: 1 }));
    const processing = (item: ExerciseMedia) =>
      ({ ...item, status: 'PROCESSING', variants: null }) as ExerciseMedia;
    lists = [
      listOf([processing(image), processing(video)]),
      listOf([image, processing(video)]),
      listOf([
        image,
        { ...video, status: 'FAILED', variants: null, failReason: 'TOO_LONG' } as ExerciseMedia,
      ]),
    ];
    scriptGets();
    renderManager();
    await screen.findAllByText('Processando…');
    const region = () =>
      screen
        .getAllByRole('status')
        .find((element) => element.hasAttribute('data-media-processing-status'))!;
    expect(region()).toHaveTextContent('');
    await waitFor(() => expect(region()).toHaveTextContent('Mídia 1 pronta.'), { timeout: 2000 });
    await waitFor(
      () =>
        expect(region()).toHaveTextContent('Mídia 2 falhou: O vídeo é mais longo que 60 segundos.'),
      { timeout: 2000 },
    );
    expect(region()).not.toHaveTextContent('Mídia 1 pronta.');
  });

  it('shows the list without write controls for a user without the permission', async () => {
    lists = [listOf([trainerMedia(imageMedia('a'))])];
    scriptGets();
    renderManager({ canWrite: false });
    await screen.findByRole('list');
    expect(screen.queryByRole('button', { name: /Remover mídia/ })).toBeNull();
    expect(screen.queryByLabelText('Escolher arquivo')).toBeNull();
  });
});

describe('MediaManager: upload', () => {
  it('asks for the rights confirmation (RN42) before an upload', async () => {
    renderManager();
    await screen.findByText('Nenhuma mídia ainda.');
    await userEvent.upload(fileInput(), file('a.jpg', 'image/jpeg', 1000));
    expect(
      screen.getByText('Confirme que você tem o direito de usar a mídia.'),
    ).toBeInTheDocument();
    expect(rights()).toHaveAttribute('aria-invalid', 'true');
    expect(http.post).not.toHaveBeenCalled();
    // The same rule for a YouTube link: the focus moves to the checkbox.
    await userEvent.type(screen.getByLabelText('Link do YouTube'), 'https://youtu.be/dQw4w9WgXcQ');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar vídeo' }));
    expect(rights()).toHaveFocus();
    expect(http.post).not.toHaveBeenCalled();
  });

  it('moves the focus to the rights checkbox after its error renders, and keeps the picked file (R-W9)', async () => {
    http.post.mockImplementation(async (path: string) =>
      path.endsWith('/uploads') ? uploadTarget : undefined,
    );
    renderManager();
    await screen.findByText('Nenhuma mídia ainda.');
    const states: Array<string | null> = [];
    rights().addEventListener('focus', () => states.push(rights().getAttribute('aria-invalid')));
    await userEvent.upload(fileInput(), file('agacho.jpg', 'image/jpeg', 2000));
    // The checkbox got the focus after its error state rendered. (user-event then gives the focus back
    // to the file input, as for a closed file dialog; a browser closes the dialog before `change`.)
    await waitFor(() => expect(states).toEqual(['true']));
    expect(rights()).toHaveAccessibleDescription(
      'Confirme que você tem o direito de usar a mídia.',
    );
    expect(
      screen.getByText('O arquivo agacho.jpg será enviado quando você confirmar.'),
    ).toBeInTheDocument();
    expect(http.post).not.toHaveBeenCalled();
    // The trainer does not pick the file again: the check of the box sends it.
    await userEvent.click(rights());
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith(
        `${BASE}/uploads`,
        expect.objectContaining({ sizeBytes: 2000 }),
        expect.anything(),
      ),
    );
  });

  it('moves the focus to the YouTube input when the link is not valid (R-W9)', async () => {
    renderManager();
    await screen.findByText('Nenhuma mídia ainda.');
    await userEvent.type(screen.getByLabelText('Link do YouTube'), 'https://vimeo.com/1');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar vídeo' }));
    const input = screen.getByLabelText('Link do YouTube');
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('asks for a caption or the steps for a video, the text alternative of a video without sound (R-W13)', async () => {
    renderManager();
    await screen.findByText('Nenhuma mídia ainda.');
    expect(
      screen.getByText(
        'Os vídeos não têm som. Escreva uma legenda ou preencha o passo a passo do exercício.',
      ),
    ).toBeInTheDocument();
  });

  it('checks the type, the size, and the duration of the file before the upload (RN40)', async () => {
    renderManager({ uploadDeps: { probeDuration: async () => 75 } });
    await screen.findByText('Nenhuma mídia ainda.');
    await userEvent.click(rights());
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(fileInput(), file('a.pdf', 'application/pdf', 1000));
    expect(screen.getByRole('alert')).toHaveTextContent('Formato não aceito');
    await user.upload(fileInput(), file('a.jpg', 'image/jpeg', 11 * MIB));
    expect(screen.getByRole('alert')).toHaveTextContent('A imagem passa de 10 MB.');
    await user.upload(fileInput(), file('a.mp4', 'video/mp4', 61 * MIB));
    expect(screen.getByRole('alert')).toHaveTextContent('O vídeo passa de 60 MB.');
    await user.upload(fileInput(), file('a.mov', 'video/quicktime', 5 * MIB));
    expect(screen.getByRole('alert')).toHaveTextContent('O vídeo passa de 60 segundos.');
    expect(http.post).not.toHaveBeenCalled();
  });

  it('blocks the upload when the exercise has 6 media (RN36)', async () => {
    lists = [
      listOf(
        Array.from({ length: 6 }, (_, i) => trainerMedia(imageMedia(String(i), { position: i }))),
      ),
    ];
    scriptGets();
    renderManager();
    await screen.findByText('6 de 6 mídias');
    expect(fileInput()).toBeDisabled();
    await userEvent.click(rights());
    await userEvent.type(screen.getByLabelText('Link do YouTube'), 'https://youtu.be/dQw4w9WgXcQ');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar vídeo' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Este exercício já tem 6 mídias. Remova uma para enviar outra.',
    );
    expect(http.post).not.toHaveBeenCalled();
  });

  it('uploads with presign, PUT, and complete, then reads the list again', async () => {
    http.post.mockImplementation(async (path: string) =>
      path.endsWith('/uploads') ? uploadTarget : undefined,
    );
    const { xhr } = renderManager();
    await screen.findByText('Nenhuma mídia ainda.');
    await userEvent.click(rights());
    await userEvent.type(screen.getByLabelText('Legenda (opcional)'), 'Posição inicial');
    const before = http.get.mock.calls.length;
    await userEvent.upload(fileInput(), file('agacho.jpg', 'image/jpeg', 2000));
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(2));
    expect(http.post).toHaveBeenNthCalledWith(
      1,
      `${BASE}/uploads`,
      {
        contentType: 'image/jpeg',
        sizeBytes: 2000,
        caption: 'Posição inicial',
        rightsConfirmed: true,
      },
      expect.objectContaining({ schema: expect.anything() }),
    );
    expect(xhr.open).toHaveBeenCalledWith('PUT', uploadTarget.uploadUrl);
    expect(xhr.setRequestHeader).toHaveBeenCalledWith('content-type', 'image/jpeg');
    expect(http.post).toHaveBeenNthCalledWith(2, `${BASE}/${uploadTarget.mediaId}/complete`);
    await waitFor(() =>
      expect(container.uiStore.getState().toasts.map((t) => t.message)).toContain(
        'Mídia enviada. O processamento começou.',
      ),
    );
    await waitFor(() => expect(http.get.mock.calls.length).toBeGreaterThan(before));
  });
  it('uploads a file dropped on the dropzone and marks the zone while a file is over it', async () => {
    http.post.mockImplementation(async (path: string) =>
      path.endsWith('/uploads') ? uploadTarget : undefined,
    );
    const { container: root } = renderManager();
    await screen.findByText('Nenhuma mídia ainda.');
    await userEvent.click(rights());
    const zone = root.querySelector<HTMLElement>('[data-dropzone]')!;
    fireEvent.dragOver(zone);
    expect(zone).toHaveClass('bg-primary-soft');
    fireEvent.dragLeave(zone);
    expect(zone).not.toHaveClass('bg-primary-soft');
    fireEvent.dragOver(zone);
    fireEvent.drop(zone, { dataTransfer: { files: [file('drop.jpg', 'image/jpeg', 3000)] } });
    expect(zone).not.toHaveClass('bg-primary-soft');
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith(
        `${BASE}/uploads`,
        expect.objectContaining({ sizeBytes: 3000 }),
        expect.anything(),
      ),
    );
  });

  it('ignores a file dropped on the dropzone when the exercise has 6 media (RN36)', async () => {
    lists = [
      listOf(
        Array.from({ length: 6 }, (_, i) => trainerMedia(imageMedia(String(i), { position: i }))),
      ),
    ];
    scriptGets();
    const { container: root } = renderManager();
    await screen.findByText('6 de 6 mídias');
    await userEvent.click(rights());
    const zone = root.querySelector<HTMLElement>('[data-dropzone]')!;
    fireEvent.drop(zone, { dataTransfer: { files: [file('drop.jpg', 'image/jpeg', 3000)] } });
    await act(async () => {});
    expect(http.post).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('announces only the start of an upload and shows the percent in a progress bar (R-W8)', async () => {
    http.post.mockImplementation(async (path: string) =>
      path.endsWith('/uploads') ? uploadTarget : undefined,
    );
    const xhr = fakeXhr();
    xhr.send.mockImplementation(() => undefined);
    renderManager({
      uploadDeps: { xhr: () => xhr as unknown as XMLHttpRequest, probeDuration: async () => 20 },
    });
    await screen.findByText('Nenhuma mídia ainda.');
    const region = document.querySelector('[data-upload-status]')!;
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toBeEmptyDOMElement();
    await userEvent.click(rights());
    await userEvent.upload(fileInput(), file('agacho.jpg', 'image/jpeg', 2000));
    await waitFor(() => expect(xhr.send).toHaveBeenCalled());
    expect(region).toHaveTextContent('Enviando agacho.jpg.');
    act(() =>
      xhr.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 } as ProgressEvent),
    );
    const bar = screen.getByRole('progressbar', { name: 'Progresso do envio de agacho.jpg' });
    expect(bar).toHaveAttribute('aria-valuetext', '50%');
    expect(bar.closest('[role="status"]')).toBeNull();
    expect(region).toHaveTextContent('Enviando agacho.jpg.');
    act(() => xhr.onload?.());
    // The end goes to the toast region (R-W10), so this region is empty again.
    await waitFor(() => expect(region).toBeEmptyDOMElement());
  });

  it('shows a distinct text for MEDIA_LIMIT_REACHED with reason IN_FLIGHT (too many items in processing)', async () => {
    renderManager();
    await screen.findByText('Nenhuma mídia ainda.');
    await userEvent.click(rights());
    http.post.mockRejectedValueOnce(
      new HttpError({
        type: 'about:blank',
        title: 'x',
        status: 409,
        code: 'MEDIA_LIMIT_REACHED',
        reason: 'IN_FLIGHT',
      }),
    );
    await userEvent.upload(fileInput(), file('a.jpg', 'image/jpeg', 2000));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Aguarde o processamento das mídias enviadas antes de enviar outras.',
    );
    expect(alert).not.toHaveTextContent('Este exercício já tem 6 mídias.');
  });

  it('shows the pt-BR text of STORAGE_QUOTA_EXCEEDED and MEDIA_LIMIT_REACHED', async () => {
    renderManager();
    await screen.findByText('Nenhuma mídia ainda.');
    await userEvent.click(rights());
    http.post.mockRejectedValueOnce(
      new HttpError({
        type: 'about:blank',
        title: 'x',
        status: 409,
        code: 'STORAGE_QUOTA_EXCEEDED',
      }),
    );
    await userEvent.upload(fileInput(), file('a.jpg', 'image/jpeg', 2000));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'O armazenamento do seu plano está cheio.',
    );
    http.post.mockRejectedValueOnce(
      new HttpError({ type: 'about:blank', title: 'x', status: 409, code: 'MEDIA_LIMIT_REACHED' }),
    );
    await userEvent.type(screen.getByLabelText('Link do YouTube'), 'https://youtu.be/dQw4w9WgXcQ');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar vídeo' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Este exercício já tem 6 mídias.'),
    );
  });
});

describe('MediaManager: media off in this environment (patch 2, MEDIA_DISABLED)', () => {
  const disabled = () =>
    new HttpError({
      type: 'about:blank',
      title: 'Service Unavailable',
      status: 503,
      code: 'MEDIA_DISABLED',
    });
  const NOTICE = 'A mídia está desativada neste ambiente.';

  it('shows the pt-BR notice in place of the load error when the list answers 503 MEDIA_DISABLED', async () => {
    http.get.mockImplementation(async () => {
      throw disabled();
    });
    const trackError = vi.spyOn(container.telemetry, 'trackError');
    const { container: dom } = renderManager();
    expect((await screen.findByText(NOTICE)).closest('[role="status"]')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Mídia' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull();
    expect(screen.queryByLabelText('Escolher arquivo')).toBeNull();
    expect(trackError).not.toHaveBeenCalled();
    await expectNoA11yViolations(dom);
  });

  it('shows the notice and no error when an upload answers 503 MEDIA_DISABLED, and locks the uploader', async () => {
    const trackError = vi.spyOn(container.telemetry, 'trackError');
    renderManager();
    await screen.findByText('Nenhuma mídia ainda.');
    await userEvent.click(rights());
    // P2-W17: the status region is in the DOM before the notice, so a screen reader reads the change.
    const region = document.querySelector('[data-media-disabled-status]');
    expect(region).toHaveAttribute('role', 'status');
    http.post.mockRejectedValueOnce(disabled());
    await userEvent.upload(fileInput(), file('a.jpg', 'image/jpeg', 2000));
    const notice = await screen.findByText(NOTICE);
    expect(notice.closest('[role="status"]')).toBe(region);
    expect(screen.queryByRole('alert')).toBeNull();
    const toasts = container.uiStore.getState().toasts;
    expect(toasts.filter((toast) => toast.kind === 'error')).toEqual([]);
    expect(trackError).not.toHaveBeenCalled();
    expect(fileInput()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Adicionar vídeo' })).toBeDisabled();
  });

  it('shows the notice when a YouTube link answers 503 MEDIA_DISABLED', async () => {
    renderManager();
    await screen.findByText('Nenhuma mídia ainda.');
    await userEvent.click(rights());
    http.post.mockRejectedValueOnce(disabled());
    await userEvent.type(screen.getByLabelText('Link do YouTube'), 'https://youtu.be/dQw4w9WgXcQ');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar vídeo' }));
    expect((await screen.findByText(NOTICE)).closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('MediaManager: failed upload and poll limit (R-A3)', () => {
  const failingXhr = () => {
    const xhr = fakeXhr(500);
    return () => xhr as unknown as XMLHttpRequest;
  };

  it('deletes the PENDING item when the PUT fails and shows the error', async () => {
    http.post.mockImplementation(async (path: string) =>
      path.endsWith('/uploads') ? uploadTarget : undefined,
    );
    http.delete.mockResolvedValue(undefined);
    renderManager({ uploadDeps: { xhr: failingXhr(), probeDuration: async () => 20 } });
    await screen.findByText('Nenhuma mídia ainda.');
    await userEvent.click(rights());
    await userEvent.upload(fileInput(), file('a.jpg', 'image/jpeg', 2000));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'O armazenamento recusou o arquivo. Tente novamente.',
    );
    expect(http.delete).toHaveBeenCalledWith(`${BASE}/${uploadTarget.mediaId}`);
    expect(http.post).not.toHaveBeenCalledWith(`${BASE}/${uploadTarget.mediaId}/complete`);
  });

  it('reports a failed delete to the telemetry and keeps the upload error', async () => {
    http.post.mockImplementation(async (path: string) =>
      path.endsWith('/uploads') ? uploadTarget : undefined,
    );
    http.delete.mockRejectedValue(new Error('network down'));
    const trackError = vi.spyOn(container.telemetry, 'trackError');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    renderManager({ uploadDeps: { xhr: failingXhr(), probeDuration: async () => 20 } });
    await screen.findByText('Nenhuma mídia ainda.');
    await userEvent.click(rights());
    await userEvent.upload(fileInput(), file('a.jpg', 'image/jpeg', 2000));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'O armazenamento recusou o arquivo. Tente novamente.',
    );
    expect(trackError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ component: 'MediaManager.discardPending' }),
    );
    warn.mockRestore();
  });

  it('stops the status poll after the maximum time, shows a message, and polls again on request', async () => {
    const processing = trainerMedia(imageMedia('a'), { status: 'PROCESSING', variants: null });
    lists = [listOf([processing])];
    scriptGets();
    renderManager({ pollMs: 20, pollMaxMs: 150 });
    const reads = () =>
      http.get.mock.calls.filter(([path]) => String(path).endsWith('/media')).length;
    expect(
      await screen.findByText(
        'O processamento está demorando mais que o normal. Verifique de novo mais tarde.',
        {},
        { timeout: 2000 },
      ),
    ).toBeInTheDocument();
    const stopped = reads();
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(reads()).toBe(stopped);
    await userEvent.click(screen.getByRole('button', { name: 'Verificar de novo' }));
    await waitFor(() => expect(reads()).toBeGreaterThan(stopped + 1));
    expect(
      screen.queryByText(
        'O processamento está demorando mais que o normal. Verifique de novo mais tarde.',
      ),
    ).toBeNull();
  });
});

describe('MediaManager: YouTube, reorder, and remove', () => {
  it('checks the YouTube link and adds it with the rights confirmation', async () => {
    http.post.mockResolvedValue(undefined);
    renderManager();
    await screen.findByText('Nenhuma mídia ainda.');
    await userEvent.type(screen.getByLabelText('Link do YouTube'), 'https://vimeo.com/1');
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar vídeo' }));
    expect(screen.getByText('Informe um link de vídeo do YouTube.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Link do YouTube'));
    await userEvent.type(
      screen.getByLabelText('Link do YouTube'),
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    );
    await userEvent.click(rights());
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar vídeo' }));
    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith(`${BASE}/youtube`, {
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        rightsConfirmed: true,
      }),
    );
  });

  it('reorders with the keyboard buttons and sends all ids in the new order', async () => {
    const a = trainerMedia(imageMedia('a', { position: 0 }));
    const b = trainerMedia(youtubeMedia('dQw4w9WgXcQ', { position: 1 }));
    lists = [listOf([a, b])];
    scriptGets();
    // The server keeps the new order: the next list read gives it.
    http.put.mockImplementation(async () => {
      lists = [
        listOf([
          { ...b, position: 0 },
          { ...a, position: 1 },
        ]),
      ];
    });
    renderManager();
    await screen.findByRole('list');
    expect(screen.getByRole('button', { name: 'Mover mídia 1 para cima' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Mover mídia 1 para baixo' }));
    expect(http.put).toHaveBeenCalledWith(`${BASE}/order`, { ids: [b.id, a.id] });
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Mídia 1: YouTube');
    expect(await screen.findByText('Mídia movida para a posição 2.')).toBeInTheDocument();
  });

  it('keeps the focus on the moved item after a keyboard move (R-W4)', async () => {
    const a = trainerMedia(imageMedia('a', { position: 0 }));
    const b = trainerMedia(imageMedia('b', { position: 1 }));
    const c = trainerMedia(imageMedia('c', { position: 2 }));
    lists = [listOf([a, b, c])];
    scriptGets();
    // The server keeps the order of the request.
    http.put.mockImplementation(async (_path: string, body: { ids: string[] }) => {
      const byId = new Map([a, b, c].map((item) => [item.id, item]));
      lists = [listOf(body.ids.map((id, position) => ({ ...byId.get(id)!, position })))];
    });
    renderManager();
    await screen.findByRole('list');
    const row = (id: string) => document.querySelector(`[data-media-id="${id}"]`)!;
    // Down from position 1: the item is at position 2, and its down button stays enabled.
    await userEvent.click(screen.getByRole('button', { name: 'Mover mídia 1 para baixo' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Mover mídia 2 para baixo' })).toHaveFocus(),
    );
    expect(row(a.id)).toContainElement(document.activeElement as HTMLElement);
    // Down again: the item is last, its down button is disabled, so the focus goes to its up button.
    await userEvent.keyboard('{Enter}');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Mover mídia 3 para cima' })).toHaveFocus(),
    );
    expect(row(a.id)).toContainElement(document.activeElement as HTMLElement);
  });

  it('reorders with drag and drop', async () => {
    const a = trainerMedia(imageMedia('a', { position: 0 }));
    const b = trainerMedia(imageMedia('b', { position: 1 }));
    lists = [listOf([a, b])];
    scriptGets();
    http.put.mockResolvedValue(undefined);
    renderManager();
    const items = within(await screen.findByRole('list')).getAllByRole('listitem');
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.dragStart(items[1]!);
    fireEvent.dragOver(items[0]!);
    fireEvent.drop(items[0]!);
    expect(http.put).toHaveBeenCalledWith(`${BASE}/order`, { ids: [b.id, a.id] });
  });

  it('removes an item after the confirmation', async () => {
    const a = trainerMedia(imageMedia('a'));
    lists = [listOf([a])];
    scriptGets();
    http.delete.mockResolvedValue(undefined);
    renderManager();
    await userEvent.click(await screen.findByRole('button', { name: 'Remover mídia 1' }));
    const confirm = screen.getByRole('group', { name: 'Remover esta mídia?' });
    expect(http.delete).not.toHaveBeenCalled();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Remover' }));
    expect(http.delete).toHaveBeenCalledWith(`${BASE}/${a.id}`);
    await waitFor(() =>
      expect(container.uiStore.getState().toasts.map((t) => t.message)).toContain(
        'Mídia removida.',
      ),
    );
    // R-W10: the toast region announces the result. The status region of the section does not repeat it.
    for (const region of screen.getAllByRole('status')) {
      expect(region).not.toHaveTextContent('Mídia removida.');
    }
  });
});

describe('MediaManager: focus of the remove confirmation (R-W11)', () => {
  it('moves the focus into the confirmation, back to "×" on cancel, and to the next row after a remove', async () => {
    const a = trainerMedia(imageMedia('a', { position: 0 }));
    const b = trainerMedia(imageMedia('b', { position: 1 }));
    lists = [listOf([a, b])];
    scriptGets();
    http.delete.mockImplementation(async () => {
      lists = [listOf([{ ...b, position: 0 }])];
    });
    renderManager();
    const removeFirst = await screen.findByRole('button', { name: 'Remover mídia 1' });
    await userEvent.click(removeFirst);
    const group = screen.getByRole('group', { name: 'Remover esta mídia?' });
    await waitFor(() =>
      expect(within(group).getByRole('button', { name: 'Cancelar' })).toHaveFocus(),
    );
    await userEvent.click(within(group).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Remover mídia 1' })).toHaveFocus(),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remover mídia 1' }));
    await userEvent.click(
      within(screen.getByRole('group', { name: 'Remover esta mídia?' })).getByRole('button', {
        name: 'Remover',
      }),
    );
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(1));
    await waitFor(() =>
      expect(document.activeElement?.closest(`[data-media-id="${b.id}"]`)).not.toBeNull(),
    );
  });
});

describe('MediaManager: platform exercise (RN37, RN38)', () => {
  it('shows the platform media and "Usar minha mídia" opens the upload of the tenant list', async () => {
    lists = [listOf([], [trainerMedia(imageMedia('p'), { owner: 'PLATFORM', tenantId: null })])];
    scriptGets();
    const { container: dom } = renderManager({ isPlatformExercise: true });
    expect(await screen.findByText('Mídia da biblioteca')).toBeInTheDocument();
    expect(
      screen.getByText('Seus clientes veem esta mídia enquanto você não enviar a sua.'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Escolher arquivo')).toBeNull();
    expect(screen.queryByRole('button', { name: /Remover mídia/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Usar minha mídia' }));
    expect(screen.getByText('Sua mídia')).toBeInTheDocument();
    expect(fileInput()).toBeEnabled();
    await expectNoA11yViolations(dom);
  });

  it('edits the platform list through the admin routes', async () => {
    const p = trainerMedia(imageMedia('p'), { owner: 'PLATFORM', tenantId: null });
    lists = [listOf([], [p])];
    scriptGets();
    http.delete.mockResolvedValue(undefined);
    renderManager({ api: platformMediaApi(container.http), isPlatformExercise: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Remover mídia 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remover' }));
    expect(http.get).toHaveBeenCalledWith(
      `/v1/admin/exercise-library/${EXERCISE_ID}/media`,
      expect.anything(),
    );
    expect(http.delete).toHaveBeenCalledWith(
      `/v1/admin/exercise-library/${EXERCISE_ID}/media/${p.id}`,
    );
    // The platform has no storage quota.
    expect(http.get).not.toHaveBeenCalledWith('/v1/tenant/storage', expect.anything());
  });
});
