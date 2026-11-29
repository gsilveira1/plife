# Inventário da integração local do BotCenter (issue #4)

> Pergunta (issue #4): na branch `wip/botcenter-integration`, o que pode ser reaproveitado sem o BotCenter e o que está acoplado a ele? E quais recursos do serviço BotCenter valem ser portados para o `plife`?

**Fontes primárias lidas**

- `gsilveira1/plife`, diff `origin/main..origin/wip/botcenter-integration` (15 commits, ponta `ba858b5`, base `3117a19` = ponta atual de `origin/main`). Todos os caminhos citados abaixo sem prefixo são dessa branch.
- `gsilveira1/botcenter`, clone raso de `main` em `de355e2` (release v0.1.0). Caminhos citados com prefixo `botcenter:`.
- Teste de aplicação: cada commit não relacionado ao BotCenter foi aplicado com `git cherry-pick` sobre `origin/main` num worktree descartável (resultados na seção 7).
- Documentação da Meta para webhooks (`X-Hub-Signature-256`): <https://developers.facebook.com/docs/graph-api/webhooks/getting-started#event-notifications>.

**Decisões que o inventário respeita** (mapa #1, tickets fechados #5, #9, #12): o BotCenter sai; um módulo novo `whatsapp` em `apps/api` substitui `botcenter` (o que for reaproveitado é **copiado**, não renomeado); dois canais atrás da porta `WhatsappChannel` (número da plataforma → Meta Cloud API direto; número próprio do tenant → Evolution API v2.3.7 via Baileys com pairing code); conceito "Remetente" (`WhatsappSender`); fila pg-boss no worker; cota, elegibilidade e consentimento checados no momento do envio; webhooks gravados pela api e processados pelo worker; bot da plataforma em todos os planos, número próprio a partir do START, IA só PRO/STUDIO, cotas mensais 100/500/2000/10000 apenas no bot da plataforma, override por tenant feito pelo admin com auditoria.

**Legenda**

- **REAPROVEITAR**: copiar para o módulo novo quase sem mudança (renomear símbolos `BotCenter*` → `Whatsapp*` faz parte da cópia).
- **ADAPTAR**: a ideia ou parte do código serve, mas precisa mudar de forma relevante para caber nas decisões.
- **DESCARTAR**: acoplado ao BotCenter ou contrário a uma decisão; não copiar.

---

## 1. Resumo executivo

| Área | Reaproveitar | Adaptar | Descartar |
| --- | --- | --- | --- |
| API | `ClientEligibilityPolicy`, `botcenter-phone.ts`, captura de `rawBody`, `client-update-audit.ts`, `paymentStatus` no mapper/service de clientes | envio ao cliente (`sendClientMessage` → enfileirar), textos por `WhatsappMessageKind`, config da plataforma e override por tenant, status do tenant, conexão de instância, verificação de assinatura (vira por canal), recepção de webhooks (gravar e enfileirar) | `BotCenterClientService`, definição do bot em JSON do BotCenter, endpoint `eligibility`, callbacks `workout-request`/`schedule-evaluation`, estado em `platform_config` + cache em memória, dedupe em memória, `consent_at` fabricado |
| Prisma | `ClientPaymentStatus` + `Client.paymentStatus` + migração `20261102000000_client_payment_status` | — | — |
| Contratos | `ClientPaymentStatus`, `paymentStatus` em `clients.ts`, `WhatsappBlockReason`, `WhatsappMessageKind`, `SendClientWhatsappMessage*`, códigos de erro `WHATSAPP_*` | `TenantWhatsappStatus`, `WhatsappPlatformConfig`/`WhatsappByPlan`, `AdminTenantWhatsappConfig`, `ConnectWhatsappInstance*`, `SetWhatsappBot*`, campos aditivos em `admin.ts` | eventos/envelopes/headers `BotCenter*`, `BotCenterEligibility*`, `BotCenterBotCallback*`, `DEFAULT_WHATSAPP_BY_PLAN` (valores errados), `whatsappPriceCents`, subpath `./botcenter` |
| authz | nada a copiar: a branch **não toca** `packages/authz` | permissões novas precisam ser decididas | — |
| Web | `errors.ts`, `QrCode.tsx` (do commit de MFA), UI de status de pagamento do cliente, polyfill de `localStorage` em `test/setup.ts` | `/app/account/whatsapp` (pairing code via api, sem SSE direto), `SendViaBotCenter` → `SendWhatsappMessage`, seção WhatsApp de `/admin/config`, override em `TenantsPage`, toggle do bot (vira IA/automação por plano) | linha "WhatsApp add-on pago" em `PlatformPlansPage`, SSE direto do navegador para o BotCenter |
| Testes | `client-eligibility.policy.spec.ts`, `botcenter-phone.spec.ts`, `client-update-audit.spec.ts`, `clients.mapper.spec.ts`, testes de UI de pagamento, `SendViaBotCenter.test.tsx` (adaptado) | blocos de `botcenter.spec.ts` sobre assinatura e bloqueio de envio; `WhatsappSettingsPage.test.tsx` | restante de `botcenter.spec.ts` e `contracts/src/botcenter.test.ts` (mocks do BotCenter) |
| Docs | `docs/bug-triage.md` (como lição: rodar `db:migrate`) | `docs/botcenter-refactor-spec.md` (regras de elegibilidade) | `docs/api-contracts.md`, `docs/feature-spec.md`, `docs/security-audit.md` (descrevem o BotCenter), `apps/api/openapi.json` (regerar) |

Commits sem relação com o BotCenter (seção 7): **todos podem ir para `main` sem conflito com `origin/main`**, desde que em dois pares ordenados: `e2f1925 → e3713f1` (dev setup, depois MFA no login) e `bd16324 → c825447` (`pnpm mfa`, depois secret do seed). `cf6fe6d` (impersonação) é independente.

---

## 2. API (`apps/api/src/botcenter` e módulos tocados)

### 2.1 Arquivos do módulo `botcenter`

| Peça | Arquivos | Classe | Motivo |
| --- | --- | --- | --- |
| Política de elegibilidade do destinatário | `apps/api/src/botcenter/client-eligibility.policy.ts`, `.spec.ts` | **REAPROVEITAR** | Pura, sem dependência do BotCenter: recebe os clientes do tenant que têm o telefone e decide `NOT_IN_PORTFOLIO` > `CLIENT_INACTIVE` > `CLIENT_OVERDUE`. É exatamente a "elegibilidade checada no envio" das decisões. Copiar para `apps/api/src/whatsapp/`; o consentimento entra como uma regra a mais (ver 2.3). |
| Normalizar e mascarar telefone | `botcenter-phone.ts`, `botcenter-phone.spec.ts` | **REAPROVEITAR** | `normalizeBrazilPhone` e `maskPhone` são genéricos. Meta Cloud API e Evolution usam número só com dígitos com DDI, que é o que `normalizeBrazilPhone` produz. |
| Busca de clientes por telefone | `botcenter-whatsapp.service.ts` (`findPortfolioClientsByPhone`, l. 561) | **REAPROVEITAR** (como função do módulo novo) | Consulta via `prisma.forTenant`, sem BotCenter. Atenção: compara telefone normalizado; vale um índice/coluna normalizada no futuro se a carteira crescer. |
| Envio ao cliente | `botcenter-whatsapp.service.ts` (`sendClientMessage`, l. 394–462; `resolveRecipientPhone`; `loadVisibleClient`; `resolveWhatsappMessageText`, l. 120–150), `botcenter-whatsapp.controller.ts` (`POST /v1/clients/:id/whatsapp/messages`, `client:write`) | **ADAPTAR** | Guardas, auditoria (`whatsapp.message.send` / `whatsapp.message.blocked`), erro 422 `WHATSAPP_RECIPIENT_BLOCKED` com `reason` e textos padrão por `kind` servem. Mas hoje chama `this.botcenter.sendTextMessage` de forma síncrona. Pelas decisões, o endpoint deve resolver o `WhatsappSender` (plataforma ou número próprio), **enfileirar no pg-boss** e o worker checar cota, elegibilidade e consentimento no momento do envio e chamar `WhatsappChannel`. A rota e o contrato podem ficar. |
| Config da plataforma (`/v1/admin/whatsapp/config`) | `botcenter-whatsapp.service.ts` (`getPlatformConfig`/`updatePlatformConfig`), controller l. 61–88 | **ADAPTAR** | O padrão (linha em `platform_config`, `platform:config:manage`, auditoria) serve, mas o conteúdo está errado para as decisões: `whatsappByPlan` liga/desliga "add-on" por plano com padrão PRO/STUDIO e `whatsappPriceCents = 4990`. O novo modelo precisa de: cota mensal por plano (100/500/2000/10000), número próprio a partir do START, IA só PRO/STUDIO. Sem preço de add-on. |
| Override por tenant (`/v1/admin/tenants/:id/whatsapp`) | `getAdminTenantWhatsapp`/`updateAdminTenantWhatsapp` (l. 217–280), controller l. 90–120 | **ADAPTAR** | O padrão admin + `platform:tenants:manage` + auditoria é o que a decisão pede ("override por tenant com auditoria"). Mas o override hoje é um booleano único (`override: boolean \| null`). Precisa virar override de cota mensal (e possivelmente de número próprio/IA), em tabela própria, não JSON em `platform_config`. |
| Status do tenant (`GET /v1/whatsapp/status`) | `getTenantStatus` (l. 281–310) | **ADAPTAR** | Útil para a UI, mas mistura instância do BotCenter (`instanceId`, `instanceStatus`, `botPublished`) com o direito do plano. Novo status: remetentes do tenant (plataforma + próprio), estado de conexão do próprio, cota usada/limite do mês. |
| Conexão de instância (`POST /v1/whatsapp/instance/connect`) | `connectInstance` (l. 312–348) + `botcenter-client.service.ts` (`ensureInstance`, `connectInstance`) | **ADAPTAR** (fluxo) / **DESCARTAR** (cliente) | O fluxo "garantir instância → pedir pairing code → mostrar código → aguardar status" é o mesmo com a Evolution, mas as chamadas são do BotCenter (`/v1/instances`, `external_ref`, `consent_at`). A Evolution v2.3.7 é chamada diretamente pelo adaptador do canal (ver 6.2 para o que copiar do `botcenter:packages/whatsapp-provider`). Pela decisão, só pairing code: remover `qrcode` do fluxo principal. |
| Publicar/ligar bot (`POST /v1/whatsapp/bot/publish`, `PUT /v1/whatsapp/bot`) | `publishBot`, `setBotEnabled` (l. 350–392), `botcenter-client.service.ts` (`publishPersonalLifeBot`, definição JSON l. 20–140) | **DESCARTAR** (implementação) / **ADAPTAR** (ideia de toggle) | O bot é uma máquina de estados hospedada no BotCenter (`PUT /v1/bots/{id}` com `instance_ids`). Sem BotCenter isso não existe. O toggle por tenant continua fazendo sentido (ligar/desligar respostas automáticas/IA), mas como flag do tenant no `plife`, gated por plano (IA só PRO/STUDIO). |
| Cliente HTTP do BotCenter | `botcenter-client.service.ts` (538 linhas) | **DESCARTAR** | Todo ele fala a API do BotCenter. Contém também `consent_at: new Date().toISOString()` (l. 292), ou seja, um consentimento fabricado no momento da criação: contraria a decisão de checar consentimento real no envio. |
| Assinatura de webhook | `botcenter-signature.ts` | **ADAPTAR** | A técnica (HMAC-SHA256, `timingSafeEqual`, vários segredos para rotação, motivos detalhados de falha) serve, mas o formato `v1=<hex>` sobre `<timestamp>.<body>` com headers `Webhook-*` é do BotCenter. Meta assina com `X-Hub-Signature-256: sha256=<hex>` sobre o corpo cru com o app secret, sem timestamp (doc da Meta citada no topo). A Evolution não usa esse esquema; o webhook dela precisa de outro mecanismo (segredo no caminho ou em header configurado na instância). Copiar a função de comparação e reescrever um verificador por canal. |
| Recepção de webhooks | `botcenter-webhooks.controller.ts`, `botcenter-webhooks.service.ts` | **ADAPTAR** (controller) / **DESCARTAR** (service) | O controller `@Public()` com verificação antes do parse serve de molde. O service processa no próprio request, deduplica num `Map` em memória (l. 48) e guarda eventos num ring buffer em memória: não sobrevive a restart nem a mais de uma réplica, e contraria a decisão "api grava, worker processa". Novo desenho: api verifica, grava a linha bruta (com chave única do id do evento para dedupe) e enfileira; o worker processa. |
| Endpoint de elegibilidade e callbacks do bot | `POST .../eligibility`, `.../workout-request`, `.../schedule-evaluation`; `handleEligibility`, `handleBotCallback`, `checkEligibility` | **DESCARTAR** | Existem só porque o motor do bot rodava fora (BotCenter chamava o `plife`). Com o bot dentro do `plife`, a política é chamada direto. Os callbacks atuais só logam (`'botcenter bot callback processed'`), não fazem nada de negócio. |
| Sincronização de status da instância | `syncInstanceStatusFromWebhook` (l. 465–495) | **ADAPTAR** | A ideia (evento de conexão atualiza estado e telefone mascarado do remetente) continua; a implementação usa cache em memória + escrita "fire-and-forget" em `platform_config`. Deve virar processamento no worker gravando em `WhatsappSender`. |
| Persistência do estado do tenant | `readTenantState`/`writeTenantState`, chave `whatsapp:tenant:<id>` em `platform_config`, `stateCache` em memória | **DESCARTAR** | Estado de domínio guardado como JSON solto numa tabela global, com cache por processo que pode divergir entre réplicas. O módulo novo precisa de tabelas próprias (`WhatsappSender`, override, uso de cota) com RLS por tenant. |
| `externalRef` / `tenantBotId` | `tenantExternalRef`, `tenantBotId`, `EXTERNAL_REF_TENANT_REGEX` | **DESCARTAR** | Identificadores do BotCenter. Na Evolution o nome da instância pode ser derivado do id do remetente. |
| DTOs Nest | `botcenter.dto.ts` | **ADAPTAR** | Classes `createZodDto` sobre contratos; recriar sobre os contratos renomeados. |
| Módulo | `botcenter.module.ts`, registro em `app.module.ts` | **DESCARTAR** | Substituído pelo módulo `whatsapp`. |

### 2.2 Fora do módulo `botcenter`

| Peça | Arquivos | Classe | Motivo |
| --- | --- | --- | --- |
| Captura do corpo cru | `apps/api/src/bootstrap.ts` (`verify: captureRawBody`) | **REAPROVEITAR** | Obrigatório para validar `X-Hub-Signature-256` da Meta, que é calculada sobre os bytes exatos do corpo. |
| Configuração | `apps/api/src/config/app-config.ts`, `apps/api/.env.example` (`BOTCENTER_BASE_URL`, `BOTCENTER_API_KEY`, `BOTCENTER_WEBHOOK_SECRET`, `BOTCENTER_BOT_SIGNING_SECRET`) | **DESCARTAR** (variáveis) | Trocar por variáveis da Meta (token, phone number id, app secret, verify token) e da Evolution (URL, API key global, segredo do webhook). O padrão de "opcional fora das operações de WhatsApp" pode ser mantido. |
| `paymentStatus` em clientes | `apps/api/src/clients/clients.mapper.ts`, `clients.service.ts`, `client-update-audit.ts` (+ specs) | **REAPROVEITAR** | Independe do canal: expõe e edita o status de pagamento, audita `paymentStatus:<novo>` no `client.update`. Pré-requisito da regra `CLIENT_OVERDUE`. |
| OpenAPI | `apps/api/openapi.json` (diffs grandes em `7e06b37` e `69fa898`) | **DESCARTAR** | Arquivo gerado; regerar com `pnpm --filter @personallife/api openapi` depois do módulo novo. Copiar o diff só traria conflito. |
| Script TOTP | `apps/api/scripts/totp.ts` | ver seção 7 | Não é do BotCenter. |

### 2.3 Lacunas que a branch não cobre e o módulo novo precisa

- **Consentimento**: a branch não tem modelo de consentimento do cliente; só envia `consent_at` fabricado ao BotCenter. A política nova precisa de um motivo de bloqueio a mais (ex.: `NO_CONSENT`).
- **Cota mensal**: inexistente na branch. Ver 6.1 (`MessageQuota` do BotCenter, diária e em Redis) como referência.
- **Fila**: a branch envia síncrono. pg-boss no worker é decisão tomada.
- **Permissões**: a branch reutiliza `tenant:read`, `tenant:manage`, `client:write`, `platform:config:manage`, `platform:tenants:read`, `platform:tenants:manage`. Ver seção 4.

---

## 3. Prisma: `ClientPaymentStatus` / `Client.paymentStatus`

| Peça | Arquivos | Classe | Motivo |
| --- | --- | --- | --- |
| Enum + coluna | `prisma/schema.prisma` (enum `ClientPaymentStatus { CURRENT OVERDUE }`, `Client.paymentStatus @default(CURRENT)`) | **REAPROVEITAR** | Conceito de domínio do `plife` (inadimplência), não do BotCenter. Os comentários citam "BotCenter" e devem virar "WhatsApp". |
| Migração | `prisma/migrations/20261102000000_client_payment_status/migration.sql` | **REAPROVEITAR** | Aditiva, `NOT NULL DEFAULT 'CURRENT'`, sem mudança de RLS (a política de `clients` já cobre a coluna). O timestamp `20261102…` é posterior à última migração de `origin/main` (`20261018040000_signup-hardening_pending_registrations`), então a ordem está correta. Ajustar só o comentário do SQL. |
| Triagem do defeito | `docs/bug-triage.md` | **DESCARTAR** (arquivo) | O "defeito" era o banco local sem `pnpm db:migrate`; não há bug no código. Vale só como lembrete no PR. |

A branch não cria nenhuma outra tabela: todo o estado do WhatsApp foi para `platform_config` (ver 2.1). As tabelas do módulo novo (remetentes, override, uso de cota, eventos de webhook, mensagens) estão todas por fazer.

---

## 4. `packages/contracts` e `packages/authz`

### 4.1 Contratos

| Peça | Arquivo | Classe | Motivo |
| --- | --- | --- | --- |
| `ClientPaymentStatus` | `packages/contracts/src/enums.ts` | **REAPROVEITAR** | Espelha o enum Prisma. |
| `paymentStatus` em create/update/DTO/summary | `packages/contracts/src/clients.ts` | **REAPROVEITAR** | Aditivo. |
| Códigos de erro `WHATSAPP_FEATURE_DISABLED`, `WHATSAPP_INSTANCE_NOT_READY`, `WHATSAPP_CLIENT_PHONE_INVALID`, `WHATSAPP_UNAVAILABLE`, `WHATSAPP_RECIPIENT_BLOCKED` | `packages/contracts/src/common.ts` | **REAPROVEITAR** | Nomes já neutros. `WHATSAPP_INSTANCE_NOT_READY` pode virar `WHATSAPP_SENDER_NOT_READY`; acrescentar um código de cota esgotada. |
| `WhatsappBlockReason`, `WhatsappMessageKind`, `SendClientWhatsappMessageRequest/Response` | `packages/contracts/src/botcenter.ts` (l. 217–223, 367–393) | **REAPROVEITAR** (mover para `whatsapp.ts`) | Neutros. A resposta de envio deve passar a devolver `queued` em vez do status do provedor. |
| `TenantWhatsappStatus`, `WhatsappByPlan`, `WhatsappPlatformConfig`, `UpdateWhatsappPlatformConfigRequest`, `AdminTenantWhatsappConfig`, `UpdateTenantWhatsappRequest` | `botcenter.ts` (l. 263–326) | **ADAPTAR** | Formas úteis, conteúdo a trocar: cota por plano em vez de booleano + preço; override de cota; remetentes. |
| `WhatsappConnectMethod`, `ConnectWhatsappInstanceRequest/Response` | `botcenter.ts` (l. 328–345) | **ADAPTAR** | Só `pairing_code`; sem `eventsUrl`. |
| `SetWhatsappBotRequest/Response`, `PublishWhatsappBotResponse` | `botcenter.ts` (l. 348–365) | **ADAPTAR** / **DESCARTAR** | `SetWhatsappBot` pode virar o toggle de automação; `Publish` é do BotCenter. |
| Headers, tolerância, eventos, envelopes, callbacks, `BotCenterEligibility*`, `BotCenterIgnoredReason`, `BotCenterInstanceStatus`, `BotCenterPhoneNumber`, `BotCenterMaskedPhone`, `BotCenterExternalRef` | `botcenter.ts` (l. 1–260) | **DESCARTAR** | Espelham a API pública do BotCenter. `BotCenterPhoneNumber` (regex E.164) e `BotCenterMaskedPhone` podem ser recriados com nome neutro se necessário. |
| `DEFAULT_WHATSAPP_BY_PLAN` | `enums.ts` | **DESCARTAR** | `PRO/STUDIO = true`, `FREE/START = false` contraria "bot da plataforma em todos os planos, número próprio a partir do START". |
| Campos aditivos de admin (`whatsappEnabled`, `whatsappOverride`, `whatsappByPlan`, `whatsappPriceCents`, `whatsappIncluded`, `tenantWhatsappEnabled`) | `packages/contracts/src/admin.ts` | **ADAPTAR** (`whatsappOverride`, `tenantWhatsappEnabled`) / **DESCARTAR** (preço, `whatsappIncluded`) | Não há add-on pago nas decisões. |
| Subpath export `./botcenter` | `packages/contracts/package.json` | **DESCARTAR** | Criar `./whatsapp` se for preciso. |
| Rotas do api-client | `packages/api-client/src/endpoints.ts` (+ teste) | **ADAPTAR** | Rotas `/v1/whatsapp/*` e `/v1/clients/:id/whatsapp/messages` podem ficar; `bot/publish` sai. |

### 4.2 `packages/authz`

A branch **não altera** `packages/authz` (nenhum arquivo no diff). Ela reaproveita permissões existentes: `tenant:read` (status), `tenant:manage` (conectar instância, ligar bot), `client:write` (enviar ao cliente), `platform:config:manage` (config global), `platform:tenants:read`/`platform:tenants:manage` (override). Nada a copiar. Recomendação para o módulo novo: decidir se `tenant:manage` basta para conectar o número próprio ou se vale uma permissão `whatsapp:manage`; o envio ao cliente com `client:write` é coerente com o resto do produto.

---

## 5. Web

| Peça | Arquivos | Classe | Motivo |
| --- | --- | --- | --- |
| Status de pagamento do cliente (form, card, aba de dados, rótulos, validação) | `apps/web/src/features/clients/ClientForm.tsx` (+ teste), `ClientCard.tsx`, `tabs/DataTab.tsx`, `labels.ts`, `validation.ts`, `testing.tsx`, `apps/web/src/i18n/clients.ts` (chaves de pagamento) | **REAPROVEITAR** | Independe do canal. Pode até ir para `main` antes do módulo novo, junto com a migração e os contratos de `paymentStatus`. |
| Tradução de erro de bloqueio | `apps/web/src/features/whatsapp/errors.ts` | **REAPROVEITAR** | Só usa `WhatsappBlockReason` e `tError`. |
| Componente de envio | `features/whatsapp/SendViaBotCenter.tsx` (+ `.test.tsx`) | **ADAPTAR** | Renomear para `SendWhatsappMessage`; texto "via BotCenter" sai; mostrar remetente (plataforma ou próprio) e cota; resposta "na fila". A regra "esconder quando desabilitado" segue válida. |
| Pontos de envio ao cliente | `clients/tabs/LinkPinTab.tsx` (+ teste), `anamnesis/trainer/RequestLinkModal.tsx`, `AnamnesesListPage.tsx`, `anamnesis/trainer/pages.test.tsx` | **ADAPTAR** | Integração do componente nos lugares certos é reaproveitável; muda só o componente importado. Manter o botão `wa.me` manual. |
| `/app/account/whatsapp` | `features/whatsapp/WhatsappSettingsPage.tsx` (+ teste), `routes.tsx`, `routes/trainer.tsx`, `i18n/whatsapp.ts`, `i18n/core.ts` | **ADAPTAR** | Rota, layout e textos servem. Mas a página abre um `EventSource` direto no `eventsUrl` do BotCenter (l. 125–170). Sem BotCenter: pedir o pairing code à api do `plife` e acompanhar o estado por polling de `GET /v1/whatsapp/status` (ou SSE servido pela própria api). Tirar QR code do fluxo (decisão: pairing code). Toggle do bot vira toggle de automação/IA, visível só em PRO/STUDIO. |
| QR code | `apps/web/src/features/auth/QrCode.tsx` (dependência `uqr@0.1.2`) | **REAPROVEITAR** (vem do commit de MFA) | Pertence ao setup de MFA; a página do WhatsApp só o reutiliza. |
| Seção WhatsApp em `/admin/config` | `features/admin/ConfigPage.tsx`, `features/admin/api.ts`, `i18n/admin-console.ts` | **ADAPTAR** | Trocar "WhatsApp por plano (liga/desliga) + preço" por "cota mensal por plano" e limites de número próprio/IA. O ajuste de resiliência de `02e98ba` (seção não quebra a página se a chamada falhar) vale manter. |
| Override no admin de tenants | `features/admin/TenantsPage.tsx` (+ teste) | **ADAPTAR** | Mesmo lugar, novo conteúdo (override de cota, com motivo para auditoria). |
| Catálogo de planos | `features/platform-plans/PlatformPlansPage.tsx`, `i18n/platform-plans.ts` | **DESCARTAR** | Mostra "WhatsApp incluso / add-on pago" e preço do add-on, conceito que não existe nas decisões. Refazer a linha mostrando cota do bot da plataforma e se o plano permite número próprio/IA. |
| Polyfill de `localStorage` nos testes | `apps/web/src/test/setup.ts` | **REAPROVEITAR** | Correção de ambiente (Node 22.12+/24 com jsdom), independe do BotCenter; entrou no commit `7e06b37` mas pode ir para `main` sozinho. |
| i18n diverso | `i18n/pt-BR.ts`, `i18n/account.ts` | ver seção 7 / **ADAPTAR** | `account.ts` é do MFA. |

---

## 6. Recursos do serviço BotCenter que valem ser portados

Repositório lido: `github.com/gsilveira1/botcenter` em `de355e2`. O acesso funcionou (clone raso público).

| Recurso | Onde está | Portar? | Por quê / como |
| --- | --- | --- | --- |
| Motor `@botcenter/engine` | `botcenter:packages/engine/src` (~1.500 linhas sem testes: `engine.ts`, `conditions.ts`, `actions.ts`, `timers.ts`, `templates.ts`, `validate.ts`, `variables.ts`) | **SIM, como cópia em `packages/`, mais tarde** | É puro (sem I/O), uma transição por entrada, testes de propriedade (`engine.property.test.ts`) e fixture de onboarding de personal trainer (`fixtures/`). Depende de `@botcenter/contracts` (tipos `BotDefinition`, `Condition`, `Action`) e de `re2` (dependência nativa, `regex.ts`). Para portar: copiar junto o `bot-definition.ts` dos contratos, avaliar trocar `re2` por regex limitada. Só faz falta quando houver bot com fluxo (bot da plataforma) ou IA com estados; para notificações não é necessário. |
| Conversas e handoff | `botcenter:apps/api/src/conversations/` (`conversations.service.ts` `handoff()`, `conversation-transition.ts`, `worker/*`) | **ADAPTAR (ideia), não copiar** | Handoff bot↔humano com versão otimista e retomada do timer do estado é útil quando o tenant liga a automação no número próprio. O código depende de Redis, BullMQ, outbox e Prisma do BotCenter; reescrever sobre pg-boss e tabelas do `plife`. |
| Fallback de menu interativo em texto | `botcenter:apps/api/src/conversations/menu-reply.ts`, `botcenter:packages/whatsapp-provider/src/evolution/request-bodies.ts` (l. 70–90) | **SIM** | Baileys/Evolution não entregam botões e listas de forma confiável; o BotCenter manda menu numerado e mapeia "1", "2." ou o título de volta para `button_reply`/`list_reply`. Pequeno e puro: copiar para o canal Evolution. No canal Meta, usar mensagens interativas nativas. |
| Purgas LGPD | `botcenter:apps/api/src/maintenance/purge.tasks.ts`, `batch-purger.ts`, `conversation-purge.task.ts`, `media-purge.task.ts` | **SIM (política), ADAPTAR (código)** | Retenções: payload bruto do provedor 7 dias, outbox 1 dia, entregas de webhook 30 dias, mensagens apagadas (não só esvaziadas, porque o telefone é dado pessoal) conforme `retentionDays` do tenant; purga em lotes. O `plife` já tem jobs de purga (`JOBS_CRON_MEDIA_PURGE_*`, `CLIENT_RETENTION_DAYS` em `.env.example`): acrescentar tarefas para `whatsapp_webhook_events` e mensagens no mesmo mecanismo. |
| Cotas | `botcenter:apps/api/src/messages/message-quota.ts`, `rate-limit/quota.service.ts` | **ADAPTAR** | A do BotCenter é **diária**, em Redis, com *fail open* e estorno (`QuotaRefund`) se o envio falha depois de consumir. O `plife` precisa de cota **mensal** e só no bot da plataforma. Portar o padrão "consumir no envio + estornar em falha + alerta", mas contando em Postgres (linha de uso por tenant/mês, `UPDATE ... WHERE used < limit`), sem Redis. |
| Aquecimento (warm-up) e token bucket | `botcenter:apps/api/src/messages/warm-up.ts`, `token-bucket.ts`, `outbound-rate-gate.ts` | **SIM, só para o canal Evolution** | Mitigação de banimento de número novo (Baileys): taxa cresce de 20 % a 100 % em 7 dias a partir da primeira conexão. `warmUpFactor` e `bucketLimits` são funções puras. O token bucket usa Redis; no `plife` dá para limitar com pg-boss (`singletonKey`/throttle por remetente) ou tabela. O canal Meta não precisa (a Meta tem seus próprios limites por tier). |
| Adaptador Evolution | `botcenter:packages/whatsapp-provider/src/evolution/` (`evolution-provider.ts` 413 l., `http.ts`, `jid.ts`, `webhook-normalizer.ts`, `webhook-schema.ts`, `inbound-content.ts`, `request-bodies.ts`) | **SIM — maior ganho direto** | Já fala Evolution v2.3.7 (mesma imagem fixada em `botcenter:infra/compose/compose.dev.yml`), inclusive pairing code (`?number=` no connect, leitura de `pairingCode`), normalização de webhook e JID. É a base natural da implementação Evolution de `WhatsappChannel`. Depende só de `undici`, `zod` e tipos de `@botcenter/contracts`. |
| Token de conexão para o navegador | `botcenter:apps/api/src/instances/connect-token.ts` | **Só se houver SSE** | Token `ct_` curto, guardado como SHA-256, para o navegador nunca ver a API key. Útil se o `plife` servir o progresso do pairing por SSE; com polling não é necessário. |

---

## 7. Commits sem relação com o BotCenter

Teste: `git cherry-pick <commit>` sobre `origin/main` (`3117a19`) num worktree descartável. Como a branch parte exatamente da ponta atual de `origin/main`, nenhum commit conflita com `main` em si; os conflitos abaixo são só de **dependência entre commits da própria branch**.

| Commit | Conteúdo | Sozinho sobre `main` | Pode ir para `main`? | Observações |
| --- | --- | --- | --- | --- |
| `e2f1925` chore(dev) | `infra/scripts/dev.sh` (aceita `--profile`, roda `db:generate`, build antes do seed), `turbo.json`, scripts `dev` de api/web (build das dependências antes), `optimizeDeps` do Vite, `depends_on` do mailpit, versão raiz 0.3.0 | aplica limpo | **Sim** | `optimizeDeps.include` já lista `uqr`, que só é instalado em `e3713f1`: aplicar os dois juntos, ou tirar `uqr` da lista. O bump para 0.3.0 alinha com a release já em `main`. |
| `e3713f1` fix(web): MFA no login | `LoginForm.tsx` (+ teste), `QrCode.tsx`, `authStore.ts` (`login` devolve `'mfa-setup'`, `enableMfa`), `i18n/account.ts`, `uqr@0.1.2`, `pnpm-lock.yaml` | **conflita** em `apps/web/astro.config.mjs` | **Sim, depois de `e2f1925`** (aplicados em ordem: sem conflito) | O backend já existe em `main` (`auth.controller.ts` `mfa/setup` e `mfa/enable`, `MfaSetupResponse` em `contracts/src/auth.ts`); o commit só liga a UI. |
| `bd16324` feat(dev): `pnpm mfa` | `apps/api/scripts/totp.ts` (gera TOTP), script `mfa` em `apps/api/package.json` e raiz | aplica limpo | **Sim** | |
| `c825447` feat(scripts): secret do seed | `totp.ts` lê `SEED_ADMIN_EMAIL`, busca `mfaSecretCiphertext` no banco e decifra com `ENCRYPTION_MASTER_KEY` | **conflita** em `totp.ts` | **Sim, depois de `bd16324`** (em ordem: sem conflito) | A formatação final do arquivo só veio em `69fa898` (commit do BotCenter); copiar a versão de `ba858b5` de `totp.ts`, não o commit cru, para passar no lint. Ressalvas: imprime o secret em claro no terminal e cai silenciosamente para o secret fixo do seed (`DEV_ADMIN_TOTP_SECRET` de `prisma/seeds/seed-dev.ts`) se o banco falhar. Aceitável por ser só dev; vale avisar no output quando houver fallback e recusar rodar com `NODE_ENV=production`. |
| `cf6fe6d` fix(auth): impersonação no boot | `authStore.ts`: ao restaurar impersonação, usa `tenantId` do token salvo e `permissionsOf(['TENANT_OWNER'])` | aplica limpo | **Sim** | Coerente com `enterImpersonation` em `main` (mesmas permissões) e com o servidor (o token de impersonação carrega só o papel `TENANT_OWNER`, ver `apps/api/src/admin/impersonation.ts`). |
| `02e98ba` fix(web) | resiliência da seção WhatsApp de `/admin/config` | — | Não isoladamente | Depende da seção criada em `7e06b37`; entra junto com a nova seção (ver 5). |
| `ba858b5` docs(bugfix) | `docs/bug-triage.md` | — | Não precisa | Ver seção 3. |
| (embutido em `7e06b37`) | polyfill de `localStorage` em `apps/web/src/test/setup.ts` | — | **Sim**, extraindo o trecho | Correção de ambiente de teste. |

Ordem sugerida para um PR de "fora do BotCenter": `e2f1925`, `e3713f1`, `bd16324`, `c825447` (+ formatação de `69fa898` em `totp.ts`), `cf6fe6d`, mais o polyfill de `test/setup.ts`. Os cinco commits aplicados nessa ordem sobre `origin/main` não geraram conflito.

Um segundo PR independente do módulo `whatsapp` pode levar **status de pagamento do cliente**: migração + `schema.prisma`, `ClientPaymentStatus` e `paymentStatus` nos contratos, mapper/service/auditoria de clientes e a UI de clientes (seções 2.2, 3, 4.1, 5). Não foi testado como cherry-pick porque está misturado em `ac97c7e`, `69fa898` e `ac96ad2`; precisa ser copiado à mão.

---

## 8. Testes

| Arquivo | Classe | Motivo |
| --- | --- | --- |
| `apps/api/src/botcenter/client-eligibility.policy.spec.ts` | **REAPROVEITAR** | Política pura. |
| `apps/api/src/botcenter/botcenter-phone.spec.ts` | **REAPROVEITAR** | Funções puras. |
| `apps/api/src/clients/client-update-audit.spec.ts`, `clients.mapper.spec.ts` | **REAPROVEITAR** | `paymentStatus`. |
| `apps/web/src/features/clients/ClientForm.test.tsx`, `LinkPinTab.test.tsx`, `anamnesis/trainer/pages.test.tsx` | **ADAPTAR** | Partes de pagamento ficam; partes que procuram "via BotCenter" mudam de texto. |
| `apps/web/src/features/whatsapp/SendViaBotCenter.test.tsx` | **ADAPTAR** | Cenários (oculto quando desabilitado, erro de bloqueio traduzido, `kind` fixo) continuam válidos. |
| `apps/web/src/features/whatsapp/WhatsappSettingsPage.test.tsx` | **ADAPTAR** | Remover os testes de `EventSource`/QR; manter estados de status e toggle. |
| `apps/web/src/features/admin/TenantsPage.test.tsx` | **ADAPTAR** | Override muda de forma. |
| `apps/api/src/botcenter/botcenter.spec.ts` (1.199 linhas) | **ADAPTAR** (bloco `verifyBotCenterWebhook`, l. 230–361, como molde do verificador da Meta; casos de bloqueio de `sendClientMessage` em l. 974+) / **DESCARTAR** (resto: mocks de `fetch` do BotCenter, callbacks, elegibilidade externa) | |
| `packages/contracts/src/botcenter.test.ts` | **DESCARTAR** (exceto casos de `WhatsappBlockReason`/`SendClientWhatsappMessageRequest`) | Valida schemas do BotCenter. |
| `packages/api-client/src/endpoints.test.ts` | **ADAPTAR** | Lista de rotas. |
| `apps/web/src/features/auth/LoginForm.test.tsx`, `apps/web/src/stores/authStore.test.ts` | **REAPROVEITAR** (com os commits de MFA/impersonação) | |

Os testes não foram executados nesta pesquisa (sem `pnpm install` no clone raso); a classificação é por leitura.

---

## 9. Riscos encontrados na branch (para não copiar por engano)

1. **Consentimento fabricado**: `consent_at: new Date().toISOString()` ao criar instância (`botcenter-client.service.ts` l. 292).
2. **Estado em memória**: `stateCache` (`botcenter-whatsapp.service.ts`) e `processedIds`/`recentEvents` (`botcenter-webhooks.service.ts` l. 48–50) quebram com mais de uma réplica e perdem dedupe no restart.
3. **Escrita "fire-and-forget"** do status da instância (`syncInstanceStatusFromWebhook`, `void this.writeTenantState(...)`).
4. **Navegador falando direto com o serviço externo** (`EventSource(eventsUrl)` em `WhatsappSettingsPage.tsx`).
5. **Modelo comercial divergente**: add-on pago com preço e liga/desliga por plano (`DEFAULT_WHATSAPP_BY_PLAN`, `whatsappPriceCents`), contrário às decisões de cota por plano.
6. **Envio síncrono** sem fila nem cota.
