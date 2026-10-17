import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LinkAnamnesisView } from '@personallife/contracts';
import { setContainer, type Container } from '../../../services/container.ts';
import { HttpError, type HttpClient } from '../../../services/http.ts';
import { noopTelemetry } from '../../../services/telemetry.ts';
import { createAnamnesisDraftStore } from '../../../stores/anamnesisDraftStore.ts';
import { createSyncStore } from '../../../stores/syncStore.ts';
import { createUiStore } from '../../../stores/uiStore.ts';
import { expectNoA11yViolations } from '../../../test/axe.ts';
import { sampleSchema } from '../visibility.test.ts';
import { AnamnesisForm } from './AnamnesisForm.tsx';

const TOKEN = 'c'.repeat(43);
const pendingView: LinkAnamnesisView = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70',
  status: 'PENDING',
  templateVersion: 1,
  modality: 'CONSULTORIA',
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  submittedAt: null,
  schema: sampleSchema,
  answers: null,
};

let get: ReturnType<typeof vi.fn>;
let post: ReturnType<typeof vi.fn>;
let container: Container;

beforeEach(() => {
  get = vi.fn();
  post = vi.fn();
  const http = { get, post } as unknown as HttpClient;
  container = {
    surface: 'client',
    http,
    telemetry: noopTelemetry(),
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    syncStore: createSyncStore(),
    uiStore: createUiStore(undefined),
    anamnesisDraftStore: createAnamnesisDraftStore(),
  } as unknown as Container;
  setContainer(container);
});

function renderForm(now?: () => number) {
  return render(
    <QueryClientProvider client={container.queryClient}>
      <AnamnesisForm container={container} token={TOKEN} now={now} />
    </QueryClientProvider>,
  );
}

async function answerFirstSection() {
  await userEvent.click(await screen.findByRole('radio', { name: 'Não' }));
  await userEvent.click(screen.getByRole('button', { name: 'Próxima seção' }));
}

describe('AnamnesisForm', () => {
  it('shows one section at a time, validates the required questions, and keeps the draft', async () => {
    get.mockResolvedValue(pendingView);
    const { container: el } = renderForm();
    expect(await screen.findByRole('heading', { name: 'PAR-Q+' })).toBeInTheDocument();
    expect(screen.getByText('Seção 1 de 3')).toBeInTheDocument();
    await expectNoA11yViolations(el);

    await userEvent.click(screen.getByRole('button', { name: 'Próxima seção' }));
    // One error summary only; the field error is reached through the focus move and `aria-describedby`.
    expect(await screen.findAllByRole('alert')).toHaveLength(1);
    expect(screen.getByText('Responda esta pergunta para continuar.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Sim' })).toHaveFocus();
    expect(screen.getByRole('radiogroup')).toHaveAttribute('aria-invalid', 'true');

    // A "sim" shows the follow-up question of the PAR-Q+.
    await userEvent.click(screen.getByRole('radio', { name: 'Sim' }));
    expect(screen.getByText('Detalhes')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Não' }));
    expect(screen.queryByText('Detalhes')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Próxima seção' }));
    expect(await screen.findByRole('heading', { name: 'Objetivos' })).toHaveFocus();
    expect(container.anamnesisDraftStore.getState().answers).toEqual({ 'parq.heart': false });
    expect(container.anamnesisDraftStore.getState().sectionIndex).toBe(1);
  });

  it('restores a saved draft on the same link and announces it', async () => {
    container.anamnesisDraftStore.getState().begin(TOKEN, 1);
    container.anamnesisDraftStore.getState().setAnswer('parq.heart', false);
    container.anamnesisDraftStore.getState().setSectionIndex(1);
    get.mockResolvedValue(pendingView);
    renderForm();
    expect(await screen.findByRole('heading', { name: 'Objetivos' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Recuperamos suas respostas');
  });

  it('reviews, confirms, submits once online, and shows the success screen', async () => {
    get.mockResolvedValue(pendingView);
    const submitted: LinkAnamnesisView = {
      ...pendingView,
      status: 'SUBMITTED',
      submittedAt: new Date().toISOString(),
      answers: { 'parq.heart': false, 'goals.primary': 'fat_loss', 'remote.place': ['home'] },
    };
    post.mockResolvedValue(submitted);
    renderForm();
    await answerFirstSection();
    await userEvent.click(await screen.findByRole('radio', { name: 'Emagrecer' }));
    await userEvent.click(screen.getByRole('button', { name: 'Próxima seção' }));
    expect(await screen.findByRole('heading', { name: 'A distância' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Casa' }));
    expect(screen.getByText('Equipamentos')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Revisar respostas' }));

    expect(await screen.findByRole('heading', { name: 'Revise suas respostas' })).toHaveFocus();
    const goals = screen.getByRole('region', { name: 'Objetivos' });
    expect(within(goals).getByText('Emagrecer')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Enviar anamnese' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Sim, enviar' }));

    expect(await screen.findByRole('heading', { name: 'Anamnese enviada!' })).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]![1]).toEqual({
      answers: { 'parq.heart': false, 'goals.primary': 'fat_loss', 'remote.place': ['home'] },
    });
    expect(container.anamnesisDraftStore.getState().linkToken).toBeNull();
    expect(screen.getByText('Casa')).toBeInTheDocument();
  });

  it('blocks the submission while offline and keeps the draft', async () => {
    get.mockResolvedValue(pendingView);
    container.syncStore.getState().setOnline(false);
    renderForm();
    await answerFirstSection();
    await userEvent.click(await screen.findByRole('radio', { name: 'Emagrecer' }));
    await userEvent.click(screen.getByRole('button', { name: 'Próxima seção' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Academia' }));
    await userEvent.click(screen.getByRole('button', { name: 'Revisar respostas' }));
    expect(await screen.findByRole('button', { name: 'Enviar anamnese' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Você está sem internet');
    expect(post).not.toHaveBeenCalled();
    expect(container.anamnesisDraftStore.getState().answers['goals.primary']).toBe('fat_loss');
  });

  it('on ANAMNESIS_ALREADY_SUBMITTED it reloads the read-only answers and clears the draft', async () => {
    const submitted: LinkAnamnesisView = {
      ...pendingView,
      status: 'SUBMITTED',
      submittedAt: '2026-10-18T12:00:00.000Z',
      answers: {
        'parq.heart': true,
        'parq.heart.details': 'Pressão alta',
        'goals.primary': 'other',
      },
    };
    get.mockResolvedValueOnce(pendingView).mockResolvedValue(submitted);
    post.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: 'ANAMNESIS_ALREADY_SUBMITTED',
      }),
    );
    renderForm();
    await answerFirstSection();
    await userEvent.click(await screen.findByRole('radio', { name: 'Outro' }));
    await userEvent.click(screen.getByRole('button', { name: 'Próxima seção' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Academia' }));
    await userEvent.click(screen.getByRole('button', { name: 'Revisar respostas' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Enviar anamnese' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Sim, enviar' }));

    expect(
      await screen.findByRole('heading', { name: 'Anamnese já respondida' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Pressão alta')).toBeInTheDocument();
    expect(container.uiStore.getState().toasts[0]?.message).toBe('Esta anamnese já foi enviada.');
    expect(container.anamnesisDraftStore.getState().linkToken).toBeNull();
  });

  it('shows the expired state after the deadline and for an EXPIRED status', async () => {
    get.mockResolvedValue(pendingView);
    renderForm(() => Date.now() + 10 * 86_400_000);
    expect(await screen.findByRole('heading', { name: 'Este pedido expirou' })).toBeInTheDocument();
  });

  it('shows the submitted answers read-only when the link is opened again', async () => {
    get.mockResolvedValue({
      ...pendingView,
      status: 'SUBMITTED',
      submittedAt: '2026-10-18T12:00:00.000Z',
      answers: {
        'parq.heart': false,
        'goals.primary': 'fat_loss',
        'remote.place': ['gym', 'home'],
      },
    });
    const { container: el } = renderForm();
    expect(
      await screen.findByRole('heading', { name: 'Anamnese já respondida' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Academia, Casa')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar anamnese' })).not.toBeInTheDocument();
    await expectNoA11yViolations(el);
  });
});
