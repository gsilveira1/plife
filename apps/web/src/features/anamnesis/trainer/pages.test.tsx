import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Anamnesis, AnamnesisTemplate, AuthUser } from '@personallife/contracts';
import { setContainer, type Container } from '../../../services/container.ts';
import type { HttpClient } from '../../../services/http.ts';
import { noopTelemetry } from '../../../services/telemetry.ts';
import { createAuthStore } from '../../../stores/authStore.ts';
import { createSyncStore } from '../../../stores/syncStore.ts';
import { createUiStore } from '../../../stores/uiStore.ts';
import { expectNoA11yViolations } from '../../../test/axe.ts';
import { anamnesisRoutes } from '../routes.tsx';
import { sampleSchema } from '../visibility.test.ts';

const CLIENT_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const user: AuthUser = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  email: 'ana@example.com',
  name: 'Ana',
  mfaEnabled: false,
  memberships: [],
  permissions: [
    'anamnesis:read',
    'anamnesis:request',
    'anamnesis-template:read',
    'anamnesis-template:manage',
  ],
  tenantId: CLIENT_ID,
};
const pending: Anamnesis = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71',
  clientId: CLIENT_ID,
  templateId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f80',
  templateVersion: 1,
  status: 'PENDING',
  modalityAtRequest: 'CONSULTORIA',
  requestedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 3 * 86_400_000 + 3_600_000).toISOString(),
  submittedAt: null,
  medicalClearanceAlert: false,
  linkId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f90',
};
const submitted: Anamnesis = {
  ...pending,
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f72',
  status: 'SUBMITTED',
  submittedAt: new Date().toISOString(),
  medicalClearanceAlert: true,
};
const template: AnamnesisTemplate = {
  id: pending.templateId,
  tenantId: null,
  name: 'Anamnese padrão',
  version: 1,
  schema: sampleSchema,
  createdAt: new Date().toISOString(),
};

let get: ReturnType<typeof vi.fn>;
let post: ReturnType<typeof vi.fn>;
let container: Container;

beforeEach(() => {
  get = vi.fn();
  post = vi.fn();
  const http = { get, post } as unknown as HttpClient;
  const telemetry = noopTelemetry();
  container = {
    surface: 'trainer',
    http,
    telemetry,
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    authStore: createAuthStore({ http: () => http, telemetry: () => telemetry }),
    syncStore: createSyncStore(),
    uiStore: createUiStore(undefined),
  } as unknown as Container;
  container.authStore.getState().setSession('tok', 900, user);
  setContainer(container);
});

function renderAt(path: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const routeTree = rootRoute.addChildren(anamnesisRoutes(() => rootRoute, container));
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const result = render(
    <QueryClientProvider client={container.queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...result, router };
}

describe('anamnesis trainer pages', () => {
  it('lists the requests with status badges, the countdown, and the medical alert tag', async () => {
    get.mockResolvedValue({ items: [pending, submitted], nextCursor: null });
    const { container: el } = renderAt(`/clients/${CLIENT_ID}/anamneses`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Anamneses' })).toBeInTheDocument();
    expect(await screen.findByText('Aguardando resposta')).toBeInTheDocument();
    expect(screen.getByText('Respondida')).toBeInTheDocument();
    expect(screen.getByText('Expira em 3 dia(s)')).toBeInTheDocument();
    expect(screen.getByText('Alerta médico')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver respostas' })).toHaveAttribute(
      'href',
      `/anamneses/${submitted.id}`,
    );
    expect(screen.getByRole('button', { name: 'Reabrir para correção' })).toBeInTheDocument();
    await expectNoA11yViolations(el);
  });

  it('requests an anamnesis and shows the link once with copy and WhatsApp share', async () => {
    get.mockResolvedValue({ items: [], nextCursor: null });
    const url = 'http://localhost:4321/l/' + 'x'.repeat(43);
    post.mockResolvedValue({
      anamnesis: pending,
      link: { id: pending.linkId, url, expiresAt: pending.expiresAt },
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderAt(`/clients/${CLIENT_ID}/anamneses`);
    expect(
      await screen.findByRole('heading', { name: 'Nenhuma anamnese ainda' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Solicitar anamnese' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    expect(within(dialog).getByText(url)).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Copiar link', hidden: true }),
    );
    expect(writeText).toHaveBeenCalledWith(url);
    expect(await within(dialog).findByText('Link copiado!')).toBeInTheDocument();
    const share = within(dialog).getByRole('link', { name: 'Enviar pelo WhatsApp', hidden: true });
    expect(share).toHaveAttribute('href', expect.stringContaining('https://wa.me/?text='));
    expect(decodeURIComponent(share.getAttribute('href') ?? '')).toContain(url);
    expect(post).toHaveBeenCalledWith(`/v1/clients/${CLIENT_ID}/anamneses`, {}, expect.anything());
  });

  it('offers Send via BotCenter in the modal when WhatsApp add-on is enabled', async () => {
    get.mockImplementation((path: string) => {
      if (path === '/v1/whatsapp/status') {
        return Promise.resolve({
          enabled: true,
          plan: 'PRO',
          planIncluded: true,
          override: null,
          priceCents: 4990,
          botcenterConfigured: true,
          instanceId: '01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7',
          externalRef: 'tenant_x',
          instanceStatus: 'connected',
          phoneMasked: '5511*****4321',
          botPublished: true,
          rateLimitPerMinute: 20,
        });
      }
      return Promise.resolve({ items: [], nextCursor: null });
    });
    const url = 'http://localhost:4321/l/' + 'y'.repeat(43);
    post.mockImplementation((path: string) => {
      if (path === `/v1/clients/${CLIENT_ID}/anamneses`) {
        return Promise.resolve({
          anamnesis: pending,
          link: { id: pending.linkId, url, expiresAt: pending.expiresAt },
        });
      }
      if (path === `/v1/clients/${CLIENT_ID}/whatsapp/messages`) {
        return Promise.resolve({
          messageId: '01928f3e-8a3b-7c4d-9e5f-0123456789ab',
          status: 'queued',
          to: '5511999990000',
          clientId: CLIENT_ID,
          kind: 'MAGIC_LINK',
          url,
        });
      }
      return Promise.reject(new Error(`unexpected POST ${path}`));
    });

    renderAt(`/clients/${CLIENT_ID}/anamneses`);
    await userEvent.click(await screen.findByRole('button', { name: 'Solicitar anamnese' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    const botcenterBtn = await within(dialog).findByRole('button', {
      name: 'Enviar pelo BotCenter',
      hidden: true,
    });
    await userEvent.click(botcenterBtn);
    await vi.waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        `/v1/clients/${CLIENT_ID}/whatsapp/messages`,
        { kind: 'MAGIC_LINK', text: undefined, url },
        expect.anything(),
      ),
    );
  });

  it('shows the answers grouped by section with the medical alert banner', async () => {
    get.mockResolvedValue({
      ...submitted,
      schema: sampleSchema,
      answers: {
        'parq.heart': true,
        'parq.heart.details': 'Pressão alta',
        'goals.primary': 'other',
        'remote.place': ['gym'],
      },
    });
    const { container: el } = renderAt(`/anamneses/${submitted.id}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('Alerta de liberação médica');
    const parq = screen.getByRole('region', { name: 'PAR-Q+' });
    expect(within(parq).getByText('Sim')).toBeInTheDocument();
    expect(within(parq).getByText('Pressão alta')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar às anamneses' })).toHaveAttribute(
      'href',
      `/clients/${CLIENT_ID}/anamneses`,
    );
    expect(get).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(el);
  });

  it('lists the templates and saves a new version from the editor', async () => {
    get.mockImplementation((path: string) =>
      Promise.resolve(path.endsWith('/anamnesis-templates') ? { items: [template] } : template),
    );
    post.mockResolvedValue({ ...template, id: 'x', tenantId: CLIENT_ID, version: 1 });
    const { router } = renderAt('/anamnesis-templates');
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Anamnese padrão' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Modelo da plataforma')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Criar cópia editável' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Editar modelo' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('somente leitura');
    const name = screen.getByLabelText('Nome do modelo');
    await userEvent.clear(name);
    await userEvent.type(name, 'Minha anamnese');
    const labels = screen.getAllByLabelText('Pergunta');
    await userEvent.clear(labels[0]!);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar nova versão' }));
    expect(await screen.findByText('A pergunta precisa de texto.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    await userEvent.type(labels[0]!, 'Problema no coração?');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar nova versão' }));
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const body = post.mock.calls[0]![1] as {
      name: string;
      previousTemplateId: string;
      schema: { sections: { questions: { label: string }[] }[] };
    };
    expect(body.name).toBe('Minha anamnese');
    expect(body.previousTemplateId).toBe(template.id);
    expect(body.schema.sections[0]!.questions[0]!.label).toBe('Problema no coração?');
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/anamnesis-templates'));
    expect(container.uiStore.getState().toasts.map((toast) => toast.message)).toContain(
      'Modelo salvo como versão 1.',
    );
  });
});
