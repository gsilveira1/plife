import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PostureForm, toFindings } from './PostureForm.tsx';
import { createUiStore } from '../../stores/uiStore.ts';
import type { HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import type { Container } from '../../services/container.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';

const CLIENT_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62';
let post: ReturnType<typeof vi.fn>;
let container: Container;

beforeEach(() => {
  post = vi.fn();
  container = {
    http: { post } as unknown as HttpClient,
    telemetry: noopTelemetry(),
    uiStore: createUiStore(undefined),
  } as unknown as Container;
});

function fakeXhr(status: number) {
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
    setTimeout(() => xhr.onload?.(), 0);
  });
  return xhr as unknown as XMLHttpRequest;
}

describe('PostureForm', () => {
  it('offers only the deviations of the active view and sends them with the view (section 8.5)', async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    post.mockResolvedValue({ id: 'p', type: 'POSTURE' });
    const { container: el } = render(
      <PostureForm container={container} clientId={CLIENT_ID} onCreated={onCreated} />,
    );
    expect(screen.getByRole('tab', { name: 'Anterior' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('checkbox', { name: 'Joelho valgo' })).toBeInTheDocument();
    expect(
      screen.queryByRole('checkbox', { name: 'Cabeça anteriorizada' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Joelho valgo' }));
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Grau de Joelho valgo' }),
      'MODERATE',
    );
    await user.type(screen.getByLabelText('Observação sobre Joelho valgo'), 'direito');

    await user.click(screen.getByRole('tab', { name: 'Lateral direita' }));
    expect(screen.getByRole('checkbox', { name: 'Cabeça anteriorizada' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Joelho valgo' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Cabeça anteriorizada' }));
    expect(screen.getByRole('tab', { name: 'Anterior (1)' })).toBeInTheDocument();
    await expectNoA11yViolations(el);

    await user.click(screen.getByRole('button', { name: 'Registrar avaliação' }));
    expect(post).toHaveBeenCalledTimes(1);
    const [path, body] = post.mock.calls[0] as [string, Record<string, unknown>];
    expect(path).toBe(`/v1/clients/${CLIENT_ID}/assessments/posture`);
    expect(body['findings']).toEqual([
      { view: 'ANTERIOR', deviation: 'KNEE_VALGUS', severity: 'MODERATE', note: 'direito' },
      { view: 'LATERAL_R', deviation: 'HEAD_FORWARD', severity: 'MILD' },
    ]);
    expect(body['photoKeys']).toEqual([]);
    expect(onCreated).toHaveBeenCalled();
  });

  it('uploads a photo of the view with progress and sends its key; a bad file shows an error', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const target = {
      key: 'tenants/t/POSTURE_PHOTO/a.jpg',
      uploadUrl: 'http://localhost:3000/v1/media/local/tenants/t/POSTURE_PHOTO/a.jpg?exp=1&sig=s',
      headers: { 'content-type': 'image/jpeg' },
      expiresAt: '2026-10-17T12:15:00.000Z',
    };
    post.mockImplementation((path: string) =>
      Promise.resolve(path === '/v1/media/uploads' ? target : { id: 'p', type: 'POSTURE' }),
    );
    render(
      <PostureForm
        container={container}
        clientId={CLIENT_ID}
        onCreated={() => undefined}
        xhr={() => fakeXhr(200)}
      />,
    );
    const input = screen.getByLabelText('Foto da vista Anterior');
    await user.upload(input, new File(['abc'], 'frente.jpg', { type: 'image/jpeg' }));
    await waitFor(() => expect(screen.getByText(/Foto enviada/)).toBeInTheDocument());
    expect(post).toHaveBeenCalledWith(
      '/v1/media/uploads',
      { purpose: 'POSTURE_PHOTO', contentType: 'image/jpeg', sizeBytes: 3 },
      expect.anything(),
    );

    await user.click(screen.getByRole('tab', { name: 'Posterior' }));
    await user.upload(
      screen.getByLabelText('Foto da vista Posterior'),
      new File(['abc'], 'x.gif', { type: 'image/gif' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Use uma imagem JPEG, PNG ou WebP.');

    await user.click(screen.getByRole('button', { name: 'Registrar avaliação' }));
    const body = post.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect(body['photoKeys']).toEqual([target.key]);
  });

  it('flattens the per-view state in checklist order', () => {
    expect(
      toFindings({
        ANTERIOR: { FLAT_FOOT: { severity: 'SEVERE', note: '  ' } },
        POSTERIOR: {},
        LATERAL_R: {},
        LATERAL_L: { KNEE_HYPEREXTENSION: { severity: 'MILD', note: 'leve' } },
      }),
    ).toEqual([
      { view: 'ANTERIOR', deviation: 'FLAT_FOOT', severity: 'SEVERE' },
      { view: 'LATERAL_L', deviation: 'KNEE_HYPEREXTENSION', severity: 'MILD', note: 'leve' },
    ]);
  });
});
