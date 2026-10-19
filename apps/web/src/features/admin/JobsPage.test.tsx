import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminJob, AdminJobDetail, AdminJobsOverview } from '@personallife/contracts';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { JobsPage } from './JobsPage.tsx';
import { makeTestContainer, platformUser, renderWithQuery } from './test-support.tsx';

const JOB_ID = '5d0b0d7e-3a8c-4c2a-9a55-0d6f5d1e2b01';
const TENANT = '0b0e6c8e-1f7d-4c1e-9d6a-2f0f6a1c9b11';
const REASON = 'Ticket 101: the bug is fixed now';
const RESULT = 'Resultado da última ação';

const counts = { created: 0, retry: 0, active: 0, completed: 0, cancelled: 0, failed: 0 };
const overview: AdminJobsOverview = {
  queues: [
    {
      name: 'anamnesis.expire',
      kind: 'PRIMARY',
      jobType: 'anamnesis.expire',
      counts: { ...counts, completed: 12 },
      cron: '5 * * * *',
      lastCompletedAt: '2026-10-18T10:05:00.000Z',
      lastFailedAt: null,
    },
    {
      name: 'anamnesis.expire.tenant',
      kind: 'TENANT',
      jobType: 'anamnesis.expire',
      counts: { ...counts, failed: 2, completed: 40 },
      cron: null,
      lastCompletedAt: '2026-10-18T10:06:00.000Z',
      lastFailedAt: '2026-10-18T09:06:00.000Z',
    },
  ],
  runnerState: 'running',
  generatedAt: '2026-10-18T10:10:00.000Z',
};

const job: AdminJob = {
  id: JOB_ID,
  queue: 'anamnesis.expire.tenant',
  state: 'failed',
  singletonKey: `anamnesis.expire:${TENANT}:20261018T09`,
  tenantId: TENANT,
  retryCount: 3,
  retryLimit: 3,
  createdOn: '2026-10-18T09:05:00.000Z',
  startedOn: '2026-10-18T09:05:01.000Z',
  completedOn: '2026-10-18T09:06:00.000Z',
};

const detail: AdminJobDetail = {
  ...job,
  data: { tenantId: TENANT, window: '20261018T09', secret: '[REDACTED]' },
  output: { message: 'boom' },
  redacted: true,
  truncated: true,
};

const manager = {
  ...platformUser,
  permissions: [...platformUser.permissions, 'platform:jobs:read', 'platform:jobs:manage'],
};

let container: ReturnType<typeof makeTestContainer>;

function mockReads(overrides: { detail?: AdminJobDetail } = {}) {
  container.get.mockImplementation((path: string) => {
    if (path === '/v1/admin/jobs/overview') return Promise.resolve(overview);
    if (path.startsWith('/v1/admin/jobs/anamnesis.expire.tenant/'))
      return Promise.resolve(overrides.detail ?? detail);
    return Promise.resolve({ items: [job], nextCursor: 'c2' });
  });
}

beforeEach(() => {
  container = makeTestContainer();
  container.authStore.getState().setSession('tok', 900, manager);
});

describe('JobsPage', () => {
  it('shows the overview with the counts, the cron, and the runner state', async () => {
    mockReads();
    const { container: el } = renderWithQuery(container, <JobsPage />);
    const table = await screen.findByRole('table', { name: 'Filas' });
    const row = within(table).getByRole('row', { name: /anamnesis\.expire\.tenant/ });
    expect(within(row).getByText('2')).toBeInTheDocument();
    expect(within(row).getByText('40')).toBeInTheDocument();
    expect(within(table).getByText('5 * * * *')).toBeInTheDocument();
    expect(screen.getByText(/Executor de tarefas da API: em execução/)).toBeInTheDocument();
    // "Rodar agora" only on a primary queue.
    expect(
      screen.getByRole('button', { name: 'Rodar agora a tarefa primária anamnesis.expire' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Rodar agora/ })).toHaveLength(1);
    await screen.findByRole('table', { name: 'Tarefas' });
    await expectNoA11yViolations(el);
  });

  it('filters the list from the overview and from the form, and pages with the cursor', async () => {
    mockReads();
    renderWithQuery(container, <JobsPage />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Ver tarefas da fila anamnesis.expire.tenant' }),
    );
    await vi.waitFor(() =>
      expect(container.get).toHaveBeenCalledWith(
        '/v1/admin/jobs?queue=anamnesis.expire.tenant',
        expect.anything(),
      ),
    );
    expect(screen.getByLabelText('Fila')).toHaveValue('anamnesis.expire.tenant');
    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'failed');
    await userEvent.type(screen.getByLabelText('Tenant (id)'), TENANT);
    await userEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    await vi.waitFor(() =>
      expect(container.get).toHaveBeenCalledWith(
        `/v1/admin/jobs?queue=anamnesis.expire.tenant&state=failed&tenantId=${TENANT}`,
        expect.anything(),
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    await vi.waitFor(() =>
      expect(container.get).toHaveBeenCalledWith(
        `/v1/admin/jobs?queue=anamnesis.expire.tenant&state=failed&tenantId=${TENANT}&cursor=c2`,
        expect.anything(),
      ),
    );
  });

  it('refuses a tenant id that is not valid, with the focus on the field', async () => {
    mockReads();
    renderWithQuery(container, <JobsPage />);
    await screen.findByRole('table', { name: 'Tarefas' });
    await userEvent.type(screen.getByLabelText('Tenant (id)'), 'not-a-uuid');
    await userEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    expect(await screen.findByText('Informe um id de tenant válido.')).toBeInTheDocument();
    expect(screen.getByLabelText('Tenant (id)')).toHaveFocus();
  });

  it('shows the detail with the formatted payload and the redacted and truncated marks', async () => {
    mockReads();
    renderWithQuery(container, <JobsPage />);
    await userEvent.click(
      await screen.findByRole('button', { name: `Detalhes da tarefa ${JOB_ID}` }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Tarefa da fila anamnesis.expire.tenant',
    });
    expect(await within(dialog).findByText('Valores sensíveis ocultados')).toBeInTheDocument();
    expect(within(dialog).getByText('Conteúdo cortado')).toBeInTheDocument();
    const data = within(dialog).getByRole('heading', {
      name: 'Dados (payload)',
    }).nextElementSibling!;
    expect(data.tagName).toBe('PRE');
    expect(data.textContent).toBe(JSON.stringify(detail.data, null, 2));
    await expectNoA11yViolations(dialog);
    expect(within(dialog).getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    // A failed job cannot be cancelled.
    expect(within(dialog).queryByRole('button', { name: 'Cancelar tarefa' })).toBeNull();
  });

  it('retries a job with a reason and a confirmation, and announces only the result', async () => {
    mockReads();
    container.post.mockResolvedValue({ job: { ...job, state: 'retry' }, auditId: 'audit-7' });
    renderWithQuery(container, <JobsPage />);
    const status = screen.getByRole('status', { name: RESULT });
    await userEvent.click(
      await screen.findByRole('button', { name: `Detalhes da tarefa ${JOB_ID}` }),
    );
    const detailDialog = await screen.findByRole('dialog');
    await userEvent.click(
      await within(detailDialog).findByRole('button', { name: 'Tentar de novo' }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Tentar de novo a tarefa' });
    const reason = within(dialog).getByLabelText(/Motivo/);
    expect(reason).toHaveFocus();
    await userEvent.type(reason, 'curto');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revisar' }));
    expect(
      await within(dialog).findByText('Descreva o motivo com pelo menos 10 caracteres.'),
    ).toBeInTheDocument();
    expect(reason).toHaveFocus();
    expect(container.post).not.toHaveBeenCalled();

    await userEvent.clear(reason);
    await userEvent.type(reason, REASON);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revisar' }));
    const summary = await within(dialog).findByText(
      `A tarefa ${JOB_ID} da fila anamnesis.expire.tenant volta para a fila e roda de novo.`,
    );
    expect(summary).toHaveFocus();
    expect(status).toHaveTextContent('');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }));

    await vi.waitFor(() =>
      expect(container.post).toHaveBeenCalledWith(
        `/v1/admin/jobs/anamnesis.expire.tenant/${JOB_ID}/retry`,
        { reason: REASON },
        expect.anything(),
      ),
    );
    // P2-W14: the live region announces a short text; the ids show on the page, outside the region.
    expect(await screen.findByRole('status', { name: RESULT })).toHaveTextContent(
      /^Tarefa enviada para nova tentativa\.$/,
    );
    expect(
      screen.getByText(`Tarefa ${JOB_ID}. Registro de auditoria audit-7.`),
    ).toBeInTheDocument();
    expect(status).not.toHaveTextContent(JOB_ID);
    // The page goes back to the detail of the job, and the focus is in the dialog (P2-W4).
    const back = await screen.findByRole('dialog', { name: /Tarefa da fila/ });
    await vi.waitFor(() => expect(back).toContainElement(document.activeElement as HTMLElement));
  });

  it('offers no cancel for an active job (the handler does not stop)', async () => {
    mockReads({ detail: { ...detail, state: 'active' } });
    renderWithQuery(container, <JobsPage />);
    await userEvent.click(
      await screen.findByRole('button', { name: `Detalhes da tarefa ${JOB_ID}` }),
    );
    const detailDialog = await screen.findByRole('dialog');
    await within(detailDialog).findByText(JOB_ID);
    expect(within(detailDialog).queryByRole('button', { name: 'Cancelar tarefa' })).toBeNull();
  });

  it('shows the state conflict of the API and returns to the reason step', async () => {
    mockReads({ detail: { ...detail, state: 'created' } });
    container.post.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: 'JOB_STATE_CONFLICT',
      }),
    );
    renderWithQuery(container, <JobsPage />);
    await userEvent.click(
      await screen.findByRole('button', { name: `Detalhes da tarefa ${JOB_ID}` }),
    );
    const detailDialog = await screen.findByRole('dialog');
    await userEvent.click(
      await within(detailDialog).findByRole('button', { name: 'Cancelar tarefa' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Cancelar a tarefa' });
    await userEvent.type(within(dialog).getByLabelText(/Motivo/), REASON);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revisar' }));
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Confirmar' }));
    expect(
      await within(dialog).findByText(
        'O estado da tarefa mudou. Atualize a lista e tente de novo.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Motivo/)).toHaveFocus();
    expect(screen.getByRole('status', { name: RESULT })).toHaveTextContent('');
  });

  it('runs a primary job now with a window', async () => {
    mockReads();
    container.post.mockResolvedValue({
      jobId: JOB_ID,
      queue: 'anamnesis.expire',
      auditId: 'audit-9',
    });
    renderWithQuery(container, <JobsPage />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Rodar agora a tarefa primária anamnesis.expire' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Rodar agora: anamnesis.expire' });
    const windowField = within(dialog).getByLabelText('Janela (opcional)');
    expect(windowField).toHaveFocus();
    await userEvent.type(windowField, 'bad window!');
    await userEvent.type(within(dialog).getByLabelText(/Motivo/), REASON);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revisar' }));
    expect(
      await within(dialog).findByText('Use até 64 letras, números, ponto, hífen ou sublinhado.'),
    ).toBeInTheDocument();
    await userEvent.clear(windowField);
    await userEvent.type(windowField, 'manual-1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revisar' }));
    expect(
      await within(dialog).findByText(
        'A tarefa primária anamnesis.expire roda agora, na janela manual-1.',
      ),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }));
    await vi.waitFor(() =>
      expect(container.post).toHaveBeenCalledWith(
        '/v1/admin/jobs/run',
        { jobType: 'anamnesis.expire', reason: REASON, window: 'manual-1' },
        expect.anything(),
      ),
    );
    expect(await screen.findByRole('status', { name: RESULT })).toHaveTextContent(
      /^Tarefa primária anamnesis\.expire enviada\.$/,
    );
    expect(
      screen.getByText(`Tarefa ${JOB_ID}. Registro de auditoria audit-9.`),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    // P2-W4: the focus goes back to the button that opened the dialog.
    expect(
      screen.getByRole('button', { name: 'Rodar agora a tarefa primária anamnesis.expire' }),
    ).toHaveFocus();
  });

  it('P2-W14: clears the live region before each result, so that two equal results are both announced', async () => {
    mockReads();
    let resolve: (value: unknown) => void = () => undefined;
    container.post.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    renderWithQuery(container, <JobsPage />);
    const status = screen.getByRole('status', { name: RESULT });
    const run = async () => {
      await userEvent.click(
        await screen.findByRole('button', {
          name: 'Rodar agora a tarefa primária anamnesis.expire',
        }),
      );
      const dialog = await screen.findByRole('dialog', { name: 'Rodar agora: anamnesis.expire' });
      await userEvent.type(within(dialog).getByLabelText(/Motivo/), REASON);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Revisar' }));
      await userEvent.click(await within(dialog).findByRole('button', { name: 'Confirmar' }));
    };
    await run();
    resolve({ jobId: null, queue: 'anamnesis.expire', auditId: 'audit-1' });
    const skipped =
      'Já existe uma tarefa primária anamnesis.expire na fila; nenhuma tarefa nova foi criada.';
    await vi.waitFor(() => expect(status).toHaveTextContent(skipped));
    await run();
    // The second action is in progress: the region is empty, so the same text is a new announcement.
    expect(status).toHaveTextContent(/^$/);
    resolve({ jobId: null, queue: 'anamnesis.expire', auditId: 'audit-2' });
    await vi.waitFor(() => expect(status).toHaveTextContent(skipped));
    expect(screen.getByText('Registro de auditoria audit-2.')).toBeInTheDocument();
  });

  it('P2-W4: gives the focus back to the opener after Escape and after the close button', async () => {
    mockReads();
    renderWithQuery(container, <JobsPage />);
    const opener = await screen.findByRole('button', { name: `Detalhes da tarefa ${JOB_ID}` });
    await userEvent.click(opener);
    let dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(JOB_ID);
    // The browser sends `cancel` to the dialog on Escape (jsdom has no native dialog).
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();

    await userEvent.click(opener);
    dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Fechar janela' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('P2-W4: gives the focus to the detail when an action goes back, and to the opener at the end', async () => {
    mockReads();
    renderWithQuery(container, <JobsPage />);
    const opener = await screen.findByRole('button', { name: `Detalhes da tarefa ${JOB_ID}` });
    await userEvent.click(opener);
    const detailDialog = await screen.findByRole('dialog');
    await userEvent.click(
      await within(detailDialog).findByRole('button', { name: 'Tentar de novo' }),
    );
    const action = await screen.findByRole('dialog', { name: 'Tentar de novo a tarefa' });
    await userEvent.click(within(action).getByRole('button', { name: 'Voltar' }));
    const back = await screen.findByRole('dialog', { name: /Tarefa da fila/ });
    await vi.waitFor(() => expect(back).toContainElement(document.activeElement as HTMLElement));
    fireEvent(back, new Event('cancel', { cancelable: true }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();
  });

  it('P2-W5 and P2-W15: "Ver tarefas" keeps its visible text in its name and moves the focus to the list', async () => {
    mockReads();
    renderWithQuery(container, <JobsPage />);
    const show = await screen.findByRole('button', {
      name: 'Ver tarefas da fila anamnesis.expire.tenant',
    });
    // WCAG 2.5.3: no aria-label; the visible text is the start of the name.
    expect(show).not.toHaveAttribute('aria-label');
    const visible = [...show.childNodes]
      .filter((node) => !(node instanceof HTMLElement && node.classList.contains('sr-only')))
      .map((node) => node.textContent)
      .join('')
      .trim();
    expect(visible).toBe('Ver tarefas');
    await userEvent.click(show);
    expect(screen.getByRole('heading', { level: 2, name: 'Tarefas' })).toHaveFocus();
  });

  it('hides the actions without platform:jobs:manage', async () => {
    container.authStore.getState().setSession('tok', 900, {
      ...platformUser,
      permissions: ['platform:jobs:read'],
    });
    mockReads();
    renderWithQuery(container, <JobsPage />);
    await screen.findByRole('table', { name: 'Filas' });
    expect(screen.queryByRole('button', { name: /Rodar agora/ })).toBeNull();
    await userEvent.click(
      await screen.findByRole('button', { name: `Detalhes da tarefa ${JOB_ID}` }),
    );
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Valores sensíveis ocultados');
    expect(within(dialog).queryByRole('button', { name: 'Tentar de novo' })).toBeNull();
  });

  it('tells the admin when the jobs are disabled', async () => {
    container.get.mockImplementation((path: string) =>
      path === '/v1/admin/jobs/overview'
        ? Promise.reject(
            new HttpError({
              type: 'about:blank',
              title: 'Service Unavailable',
              status: 503,
              code: 'JOBS_DISABLED',
            }),
          )
        : Promise.resolve({ items: [], nextCursor: null }),
    );
    renderWithQuery(container, <JobsPage />);
    expect(
      await screen.findByText('As tarefas estão desligadas neste ambiente.'),
    ).toBeInTheDocument();
    expect(await screen.findByText('Nenhuma tarefa encontrada')).toBeInTheDocument();
  });
});
