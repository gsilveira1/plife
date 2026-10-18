import { screen, within } from '@testing-library/react';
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
    expect(screen.getByText(/Executor de jobs da API: em execução/)).toBeInTheDocument();
    // "Rodar agora" only on a primary queue.
    expect(
      screen.getByRole('button', { name: 'Rodar agora o job primário anamnesis.expire' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Rodar agora/ })).toHaveLength(1);
    await screen.findByRole('table', { name: 'Jobs' });
    await expectNoA11yViolations(el);
  });

  it('filters the list from the overview and from the form, and pages with the cursor', async () => {
    mockReads();
    renderWithQuery(container, <JobsPage />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Ver os jobs da fila anamnesis.expire.tenant' }),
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
    await screen.findByRole('table', { name: 'Jobs' });
    await userEvent.type(screen.getByLabelText('Tenant (id)'), 'not-a-uuid');
    await userEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    expect(await screen.findByText('Informe um id de tenant válido.')).toBeInTheDocument();
    expect(screen.getByLabelText('Tenant (id)')).toHaveFocus();
  });

  it('shows the detail with the formatted payload and the redacted and truncated marks', async () => {
    mockReads();
    renderWithQuery(container, <JobsPage />);
    await userEvent.click(await screen.findByRole('button', { name: `Detalhes do job ${JOB_ID}` }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Job da fila anamnesis.expire.tenant',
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
    expect(within(dialog).queryByRole('button', { name: 'Cancelar job' })).toBeNull();
  });

  it('retries a job with a reason and a confirmation, and announces only the result', async () => {
    mockReads();
    container.post.mockResolvedValue({ job: { ...job, state: 'retry' }, auditId: 'audit-7' });
    renderWithQuery(container, <JobsPage />);
    const status = screen.getByRole('status', { name: RESULT });
    await userEvent.click(await screen.findByRole('button', { name: `Detalhes do job ${JOB_ID}` }));
    const detailDialog = await screen.findByRole('dialog');
    await userEvent.click(
      await within(detailDialog).findByRole('button', { name: 'Tentar de novo' }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Tentar de novo o job' });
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
      `O job ${JOB_ID} da fila anamnesis.expire.tenant volta para a fila e roda de novo.`,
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
    expect(await screen.findByRole('status', { name: RESULT })).toHaveTextContent(
      'Job enviado para nova tentativa. Registro de auditoria audit-7.',
    );
    // The page goes back to the detail of the job.
    expect(await screen.findByRole('dialog', { name: /Job da fila/ })).toBeInTheDocument();
  });

  it('offers no cancel for an active job (the handler does not stop)', async () => {
    mockReads({ detail: { ...detail, state: 'active' } });
    renderWithQuery(container, <JobsPage />);
    await userEvent.click(await screen.findByRole('button', { name: `Detalhes do job ${JOB_ID}` }));
    const detailDialog = await screen.findByRole('dialog');
    await within(detailDialog).findByText(JOB_ID);
    expect(within(detailDialog).queryByRole('button', { name: 'Cancelar job' })).toBeNull();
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
    await userEvent.click(await screen.findByRole('button', { name: `Detalhes do job ${JOB_ID}` }));
    const detailDialog = await screen.findByRole('dialog');
    await userEvent.click(
      await within(detailDialog).findByRole('button', { name: 'Cancelar job' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Cancelar o job' });
    await userEvent.type(within(dialog).getByLabelText(/Motivo/), REASON);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revisar' }));
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Confirmar' }));
    expect(
      await within(dialog).findByText('O estado do job mudou. Atualize a lista e tente de novo.'),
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
      await screen.findByRole('button', { name: 'Rodar agora o job primário anamnesis.expire' }),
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
        'O job primário anamnesis.expire roda agora, na janela manual-1.',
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
      `Job primário anamnesis.expire enviado (${JOB_ID}). Registro de auditoria audit-9.`,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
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
    await userEvent.click(await screen.findByRole('button', { name: `Detalhes do job ${JOB_ID}` }));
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
    expect(await screen.findByText('Os jobs estão desligados neste ambiente.')).toBeInTheDocument();
    expect(await screen.findByText('Nenhum job encontrado')).toBeInTheDocument();
  });
});
