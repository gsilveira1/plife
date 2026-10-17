import { After, Given, Then, When } from '@cucumber/cucumber';
import type { AuditPage, PlatformConfig, TenantAccessResponse } from '@personallife/contracts';
import { adminRequest, adminState, loginAsAdmin, requestAs } from '../support/admin.js';
import type { ApiWorld } from '../support/world.js';

Given('que estou autenticado como admin da plataforma com MFA', async function (this: ApiWorld) {
  await loginAsAdmin(this);
});

Given('existe um tenant de treinador', async function (this: ApiWorld) {
  await this.loginAsTrainer();
  const me = await this.request('GET', '/v1/auth/me');
  this.expectStatus(200);
  const tenantId = (me.body as { tenantId: string | null }).tenantId;
  if (!tenantId) throw new Error('the BDD trainer has no tenant');
  adminState(this).tenantId = tenantId;
});

Given(
  'existe um tenant de treinador no plano {string}',
  async function (this: ApiWorld, plan: string) {
    await this.loginAsTrainer();
    const me = await this.request('GET', '/v1/auth/me');
    this.expectStatus(200);
    const tenantId = (me.body as { tenantId: string | null }).tenantId;
    if (!tenantId) throw new Error('the BDD trainer has no tenant');
    adminState(this).tenantId = tenantId;
    await adminRequest(this, 'PUT', `/v1/admin/tenants/${tenantId}/plan`, {
      plan,
      reason: 'BDD: plan fixture for the plan limit scenario',
    });
    this.expectStatus(200);
  },
);

When(
  'o admin pede acesso ao tenant com o motivo {string}',
  async function (this: ApiWorld, reason: string) {
    const tenantId = adminState(this).tenantId;
    if (!tenantId) throw new Error('no tenant in this scenario');
    const response = await adminRequest(this, 'POST', `/v1/admin/tenants/${tenantId}/access`, {
      reason,
    });
    if (response.status === 201) {
      const body = response.body as TenantAccessResponse;
      adminState(this).accessToken = body.accessToken;
      adminState(this).accessExpiresAt = body.expiresAt;
    }
  },
);

Then('o acesso expira em 30 minutos', function (this: ApiWorld) {
  const expiresAt = adminState(this).accessExpiresAt;
  if (!expiresAt) throw new Error('no access was granted in this scenario');
  const remaining = new Date(expiresAt).getTime() - Date.now();
  if (remaining < 29 * 60 * 1000 || remaining > 31 * 60 * 1000)
    throw new Error(`access expires in ${Math.round(remaining / 1000)} s, expected 30 minutes`);
});

When(
  'o admin usa o token de acesso para chamar GET {string}',
  async function (this: ApiWorld, path: string) {
    const token = adminState(this).accessToken;
    if (!token) throw new Error('no access token in this scenario');
    await requestAs(this, token, 'GET', path);
  },
);

Then('a sessão descreve o tenant acessado', function (this: ApiWorld) {
  const body = this.lastResponse?.body as { tenantId?: string; permissions?: string[] };
  const expected = adminState(this).tenantId;
  if (body.tenantId !== expected)
    throw new Error(`session tenant is ${body.tenantId}, expected ${expected}`);
  if (!body.permissions?.includes('client:read:tenant'))
    throw new Error('the access session must carry the TENANT_OWNER permissions');
  if (body.permissions.some((p) => p.startsWith('platform:')))
    throw new Error('the access session must not carry platform permissions');
});

async function findAudit(
  world: ApiWorld,
  action: string,
  reason: string | undefined,
  tenantId: string | undefined,
): Promise<boolean> {
  const query = new URLSearchParams({ action, limit: '100' });
  if (tenantId) query.set('tenantId', tenantId);
  const response = await adminRequest(world, 'GET', `/v1/admin/audit?${query.toString()}`);
  world.expectStatus(200);
  const page = response.body as AuditPage;
  return page.items.some(
    (entry) => entry.action === action && (reason === undefined || entry.reason === reason),
  );
}

Then(
  'a auditoria do tenant tem a ação {string} com o motivo {string}',
  async function (this: ApiWorld, action: string, reason: string) {
    const tenantId = adminState(this).tenantId;
    if (!(await findAudit(this, action, reason, tenantId)))
      throw new Error(`no audit row ${action} with reason "${reason}" for tenant ${tenantId}`);
  },
);

Then(
  'a auditoria da plataforma tem a ação {string}',
  async function (this: ApiWorld, action: string) {
    if (!(await findAudit(this, action, undefined, undefined)))
      throw new Error(`no audit row ${action}`);
  },
);

async function readConfig(world: ApiWorld): Promise<PlatformConfig> {
  const response = await adminRequest(world, 'GET', '/v1/admin/config');
  world.expectStatus(200);
  return response.body as PlatformConfig;
}

async function setLimit(world: ApiWorld, plan: string, limit: number): Promise<void> {
  const current = await readConfig(world);
  adminState(world).originalConfig ??= current;
  await adminRequest(world, 'PUT', '/v1/admin/config', {
    ...current,
    planLimits: { ...current.planLimits, [plan]: limit },
  });
}

When(
  'o admin define o limite do plano {string} como {int}',
  async function (this: ApiWorld, plan: string, limit: number) {
    await setLimit(this, plan, limit);
  },
);

Given(
  'que o limite do plano {string} é {int}',
  async function (this: ApiWorld, plan: string, limit: number) {
    await setLimit(this, plan, limit);
    this.expectStatus(200);
  },
);

Then(
  'a configuração da plataforma mostra o limite {string} igual a {int}',
  async function (this: ApiWorld, plan: string, limit: number) {
    const config = await readConfig(this);
    const value = config.planLimits[plan as keyof PlatformConfig['planLimits']];
    if (value !== limit) throw new Error(`limit of ${plan} is ${value}, expected ${limit}`);
  },
);

When('o treinador cria {int} clientes ativos', async function (this: ApiWorld, count: number) {
  await this.loginAsTrainer();
  for (let i = 0; i < count; i += 1) {
    await this.request('POST', '/v1/clients', {
      name: `Cliente limite ${Date.now()}-${i}`,
      modality: 'PRESENCIAL',
    });
  }
});

Then(
  'a última resposta tem o status {int} com o código {string}',
  function (this: ApiWorld, status: number, code: string) {
    this.expectStatus(status);
    const body = this.lastResponse?.body as { code?: string };
    if (body.code !== code) throw new Error(`code is ${body.code}, expected ${code}`);
  },
);

/** RN37 scenarios change the platform configuration: restore it so the other suites keep the seeded limits. */
After({ tags: '@rn37' }, async function (this: ApiWorld) {
  const original = adminState(this).originalConfig;
  if (!original) return;
  await adminRequest(this, 'PUT', '/v1/admin/config', original);
  this.expectStatus(200);
});
