# PersonalLife: Arquitetura de Software

CRM para personal trainers · Versão 1.0 · 17/10/2026 · Status: arquitetura aprovada

Mudanças da 1.0: limites de plano aprovados; documento fechado para início da implementação, com três pendências adiadas.

Mudanças da 0.9: fórmulas de dobras conferidas contra o arquivo original da planilha (seção 8.1); sem pendências de cálculo.

Mudanças da 0.8: nome do produto (PersonalLife); modelo de negócio (seção 1.3); biblioteca de exercícios a partir da base CC0 em português (seção 8.3); **link fixo por cliente** no lugar do link por ficha; anamnese padrão única baseada no PAR-Q+ com seção extra para consultoria e híbrido (seção 8.4); checklist postural padrão (seção 8.5).

Mudanças da 0.7: todas as propostas da seção 14 confirmadas pelo usuário.

Mudanças da 0.6: nuvem definida como Fly.io, com PostgreSQL em contêiner próprio; seção 12 reescrita com topologia, backup, alta disponibilidade e responsabilidades de operação do banco.

Mudanças da 0.5: avaliações postural e de dobras cutâneas, liberadas por flag em cada cliente (RN28 a RN35), com o cálculo da planilha de referência (seção 8.1); avaliação de banco NoSQL, mantendo PostgreSQL (seção 8.2).

Mudanças da 0.4: cliente com três modalidades (presencial, consultoria e híbrido), RN23 a RN27.

Mudanças da 0.3: multi-tenancy desde o início; três tipos de usuário (admin, treinador, cliente); RBAC; links mágicos protegidos por token **e** senha (PIN), para ficha e para anamnese; telemetria com OpenTelemetry; esteira com testes unitários, de integração, de comportamento, E2E, de carga e exploratórios.

Mudanças da 0.2: o cliente não tem conta nem login; uma ficha ativa por cliente, com histórico.

## 1. Contexto e escopo do MVP

Aplicativo para personal trainers gerenciarem seus clientes (alunos) e os treinos prescritos a eles, entregue como **PWA** (instalável no celular e usável no navegador do desktop).

**Dentro do MVP**
- Cadastro e gestão de clientes (dados pessoais, objetivo, status ativo/inativo).
- **Anamnese** enviada ao cliente por link mágico e respondida por ele.
- Biblioteca de exercícios (base padrão da plataforma + exercícios próprios do tenant).
- Montagem de fichas de treino: cada ficha tem N treinos (A, B, C...) e cada treino tem N exercícios com séries, repetições, carga, descanso e observações.
- Página do cliente aberta pelo **link mágico do cliente**, que sempre mostra a ficha ativa: treino da vez, controles de execução (marcar séries, carga usada, cronômetro de descanso) e registro da execução, **funcionando offline** na academia.
- Histórico de fichas e de execuções por cliente.
- Console de administração da plataforma (tenants, usuários, biblioteca padrão, suporte).

**Fora do MVP (fases seguintes)**: agenda, pagamentos/cobrança (os limites de plano já valem no MVP, seção 1.3), avaliação física completa, chat, notificações push, recursos de estúdio com vários treinadores (o modelo já suporta, a interface vem depois).

### 1.1 Regras de negócio

**Tenants e usuários**
- RN01. O sistema é **multi-tenant desde o início**. Um tenant é a conta contratante (um personal autônomo ou, no futuro, um estúdio). Nenhum dado atravessa tenants.
- RN02. Há **três tipos de usuário**:
  - **Admin**: equipe da plataforma; cuida do sistema e do produto. Não pertence a nenhum tenant.
  - **Treinador**: pertence a um tenant; gerencia clientes, anamneses e fichas.
  - **Cliente**: pessoa atendida pelo treinador; pertence a um tenant.
- RN03. Admins e treinadores têm conta e fazem login. O **cliente não tem perfil de acesso**: usa o app só pelos links mágicos que o treinador gera.
- RN04. No MVP, cada treinador ganha um tenant próprio ao se cadastrar. O modelo já aceita vários treinadores por tenant, sem migração.
- RN05. Admins só acessam dados de um tenant pelo console de administração, com **motivo registrado e auditoria** de cada acesso. Login de admin exige MFA.
- RN06. O que cada usuário pode fazer é definido por **papéis e permissões (RBAC)**, seção 5.

**Fichas de treino**
- RN07. Toda ficha pertence a **um único cliente**.
- RN08. Um cliente pode ter **no máximo uma ficha ativa** por vez.
- RN09. Ao ativar uma nova ficha, a ativa anterior é **arquivada automaticamente** na mesma operação. Fichas arquivadas não são excluídas: formam o **histórico** do cliente, junto com as execuções registradas nelas.
- RN10. Uma ficha contém **N treinos**, ordenados; cada treino contém **N exercícios** com a prescrição.
- RN11. Estados da ficha: `RASCUNHO` (em montagem, sem link válido) → `ATIVA` → `ARQUIVADA`. Ficha arquivada é somente leitura.
- RN12. Para reaproveitar uma ficha, o treinador a **duplica** (inclusive de outro cliente do mesmo tenant); a cópia nasce como rascunho e é independente da original.

**Links mágicos**
- RN13. O treinador gera links mágicos de dois tipos: o **link do cliente**, fixo, que dá acesso à ficha de treino, e o **link de anamnese**, um por pedido de anamnese. Ele envia o link ao cliente (ex.: WhatsApp).
- RN14. Todo link é protegido por **token e senha**: o token vai na URL e a senha é um **PIN de 6 dígitos do cliente**, definido pelo treinador e informado ao cliente por outro canal ou pessoalmente. O mesmo PIN vale para todos os links do cliente.
- RN15. Após 5 PINs errados, os links do cliente ficam bloqueados por 15 minutos e o treinador é avisado. O treinador pode redefinir o PIN.
- RN16. Cada link dá acesso **somente** ao seu objeto: o link do cliente, à ficha ativa daquele cliente, ao histórico de execuções e às avaliações liberadas; o link de anamnese, àquela anamnese. Nunca dá acesso a outros clientes nem à área do treinador.
- RN17. O treinador pode **revogar e gerar um novo link** a qualquer momento; o anterior para de funcionar na hora.
- RN18. O link do cliente é **fixo**: quando o treinador ativa uma nova ficha, o mesmo link passa a mostrar a nova ficha automaticamente, sem reenviar nada. Se o cliente não tiver ficha ativa, o link mostra "nenhuma ficha ativa, fale com seu personal" e não aceita novos registros. Um cliente tem no máximo um link do cliente válido por vez.
- RN19. Link de anamnese: aceita **um envio**; depois fica somente leitura para o cliente. Expira em 7 dias se não for respondido. O treinador pode reabrir para correção, gerando novo link.
- RN20. Na primeira abertura de qualquer link, o cliente aceita o termo de uso e o consentimento para dados de saúde (LGPD); o aceite fica registrado.

**Treino da vez**
- RN21. O "treino da vez" é o treino seguinte ao último concluído, em ordem circular (A → B → C → A). Sem execuções, é o primeiro. O cliente pode escolher outro manualmente.
- RN22. Uma execução iniciada e não concluída pode ser retomada; registros de séries são apenas acrescentados, nunca sobrescritos.

**Modalidades do cliente**
- RN23. Todo cliente tem **uma modalidade**:
  - **Presencial**: o treinador acompanha os treinos pessoalmente.
  - **Consultoria**: atendimento a distância; o cliente treina sozinho seguindo a ficha.
  - **Híbrido**: combina sessões presenciais e treinos feitos sozinho.
- RN24. A modalidade é obrigatória no cadastro e pode ser alterada; cada mudança fica registrada com data, e as fichas e execuções anteriores não mudam.
- RN25. Toda execução de treino registra **quem registrou** (o cliente, pelo link, ou o treinador, na área dele) e **como foi feita** (presencial ou sozinho).
  - Presencial: o padrão é o treinador registrar a sessão na área dele; o link do cliente é opcional.
  - Consultoria: o registro é sempre do cliente, pelo link do cliente; não há sessão presencial.
  - Híbrido: os dois caminhos valem; a execução é marcada como presencial ou sozinho.
- RN26. As regras de ficha, link e anamnese (RN07 a RN20) valem para as três modalidades.
- RN27. A modalidade aparece como filtro na lista de clientes e nos relatórios, e servirá de base para agenda e cobrança nas fases seguintes (presencial e híbrido agendam sessões; consultoria tende a ser cobrada por plano mensal).

**Avaliações físicas**
- RN28. O cliente pode ter direito a dois tipos de avaliação: **postural** e **de dobras cutâneas** (composição corporal, com perimetria).
- RN29. O direito a cada avaliação é ligado ou desligado por **flag em cada cliente**, pelo treinador. Com a flag desligada, o treinador não consegue registrar aquela avaliação para o cliente e ela não aparece para o cliente.
- RN30. Desligar uma flag não apaga avaliações já feitas; elas continuam no histórico do treinador.
- RN31. **Dobras cutâneas**: o treinador registra peso, altura, idade na data e as dobras em milímetros (peitoral, tríceps, axilar média, subescapular, coxa, supra-ilíaca, abdominal, bíceps, supra-espinhal, panturrilha) e as perimetrias em centímetros (braço relaxado, braço contraído, antebraço, tórax, cintura, quadril, coxa, panturrilha).
- RN32. O cálculo segue a planilha de referência do produto: **Jackson & Pollock de 7 dobras** para a densidade corporal, **Siri** para o percentual de gordura, e daí gordura absoluta, massa magra e peso ideal (seção 8.1). A equação usada é a do sexo informado no cadastro do cliente.
- RN33. **Postural**: o treinador registra, por vista (anterior, posterior, lateral direita e lateral esquerda), os desvios observados a partir da lista padrão (seção 8.5), com grau (leve, moderado, acentuado), observações e fotos.
- RN34. Toda avaliação guarda os valores medidos, o protocolo e a versão do cálculo usados e os resultados calculados naquele momento. Uma mudança futura de fórmula não altera avaliações antigas.
- RN35. Com a flag ligada, o cliente vê suas avaliações e a evolução (gráfico de % de gordura e peso) numa aba "Avaliações" na página da ficha.

### 1.3 Modelo de negócio

- **Assinatura mensal por treinador** (por tenant), com plano grátis limitado e planos pagos por faixa de clientes ativos.
- Planos com limites aprovados (preços a definir depois):

| Plano | Clientes ativos | Observação |
|---|---|---|
| `FREE` | até 5 | Para experimentar; todas as funções do MVP |
| `START` | até 20 | |
| `PRO` | até 60 | |
| `STUDIO` | sem limite, vários treinadores | Quando a interface de estúdio existir |

- RN36. Ao atingir o limite do plano, o treinador não consegue **ativar** novos clientes, mas nada é bloqueado para os clientes que já estão ativos; inativar um cliente libera a vaga.
- RN37. Os limites ficam em configuração da plataforma, editável pelo admin, e não no código, para ajustar sem deploy.
- A cobrança em si (gateway, Pix, cartão) fica para depois do MVP; no MVP o admin muda o plano do tenant manualmente.

### 1.2 Regras de código

- RC01. O app tem **telemetria** (traces, métricas e logs) para observabilidade, seção 10.
- RC02. O app tem uma **esteira de entrega com testes automatizados**: unitários, integração, comportamento (BDD), E2E, carga e exploratórios, seção 11.
- RC03. Toda autorização passa pelo **sistema RBAC**; nenhuma rota checa papel "na mão".
- RC04. Toda tabela de dados de tenant carrega `tenantId` e é protegida por **Row Level Security** no banco, além do filtro na aplicação.
- RC05. Telemetria e logs **nunca** carregam dados pessoais ou de saúde (nome, telefone, respostas da anamnese, PIN, token).

## 2. Requisitos não funcionais

| Tema | Meta |
|---|---|
| Uso móvel | Mobile-first, instalável, tela de treino utilizável com uma mão |
| Offline | Cliente abre o treino do dia e registra séries sem internet; sincroniza ao reconectar |
| Desempenho | Primeira carga < 2,5 s em 4G; API p95 < 300 ms |
| Disponibilidade | 99,5% mensal no MVP |
| Privacidade | **LGPD**; anamnese e observações de saúde são dados pessoais sensíveis (art. 11) |
| Isolamento | Nenhum dado atravessa tenants (aplicação + RLS no banco) |
| Observabilidade | Toda requisição rastreável ponta a ponta do PWA ao banco |
| Custo | Infra de MVP barata e que escale a zero ou perto disso |
| Portabilidade | Tudo em contêiner/estático e telemetria em padrão aberto (OTLP) |

## 3. Visão geral

```mermaid
flowchart LR
  Admin((Admin)) -- login + MFA --> UI
  Treinador((Treinador)) -- login --> UI
  Cliente((Cliente)) -- link mágico + PIN --> UI
  subgraph PWA["PWA (Astro + React islands + Zustand)"]
    UI[Console admin / Área do treinador / Página do cliente] --> Store[Zustand stores]
    Store --> Sync[Fila de sincronização]
    Sync --> IDB[(IndexedDB)]
    SW[Service Worker] -. cache .-> UI
  end

  CDN[CDN / hospedagem estática] --> PWA
  Sync -- HTTPS REST --> API

  subgraph Backend["API NestJS (monólito modular)"]
    API[Guards: auth + RBAC + tenant] --> Svc[Serviços de domínio]
    Svc --> Prisma[Prisma Client + contexto de tenant]
  end

  Prisma --> DB[(PostgreSQL com RLS)]
  Svc --> Obj[(Object storage)]
  Svc --> Mail[E-mail transacional]

  PWA -. OTLP .-> Col[OpenTelemetry Collector]
  Backend -. OTLP .-> Col
  Col --> Obs[(Traces / métricas / logs)]
```

Estilo arquitetural: **monólito modular** no backend e **front-end estático** servido por CDN. Para o tamanho do produto, microsserviços só adicionariam custo operacional. Os módulos do NestJS têm fronteiras claras, então extrair um serviço no futuro (ex.: pagamentos) é viável.

## 4. Organização do código (monorepo)

```
crm-personal/
├─ apps/
│  ├─ web/            # Astro (PWA): console admin, área do treinador, página do cliente
│  └─ api/            # NestJS
├─ packages/
│  ├─ contracts/      # Schemas Zod + tipos compartilhados (DTOs, enums)
│  ├─ authz/          # Catálogo de permissões e papéis (usado pela API e pelo front)
│  ├─ api-client/     # Cliente TS gerado a partir do OpenAPI
│  ├─ telemetry/      # Setup OpenTelemetry compartilhado (node e browser)
│  ├─ assessments/    # Cálculos das avaliações (funções puras, usadas pela API e pelo front)
│  └─ config/         # tsconfig, eslint, prettier compartilhados
├─ tests/
│  ├─ behavior/       # Features Gherkin (pt-BR) + steps
│  ├─ e2e/            # Playwright
│  ├─ load/           # Cenários k6
│  └─ exploratory/    # Charters e relatórios de sessões exploratórias
├─ prisma/            # schema.prisma, migrations (incl. políticas RLS em SQL), seeds
├─ turbo.json
└─ pnpm-workspace.yaml
```

- **pnpm workspaces + Turborepo** para builds incrementais e cache.
- `packages/contracts` é a fonte única dos formatos de dados: o front valida formulários com os mesmos schemas Zod que a API usa (via `nestjs-zod`).
- `packages/assessments` concentra as fórmulas de avaliação: a API calcula e grava, o front mostra a prévia ao digitar, e os dois usam o mesmo código.
- `packages/authz` é a fonte única das permissões: a API aplica, o front só esconde botões que o usuário não pode usar.

## 5. Multi-tenancy, usuários e RBAC

### 5.1 Tenants

- **Modelo de isolamento**: banco compartilhado, esquema compartilhado, coluna `tenantId` em toda tabela de tenant. É o modelo mais barato e simples de operar; isolamento por banco ou esquema só se justifica com exigência contratual de um cliente grande.
- **Duas camadas de proteção** (RC04):
  1. **Aplicação**: o `TenantContext` (via `AsyncLocalStorage`) guarda o `tenantId` da requisição; uma extensão do Prisma Client injeta `where: { tenantId }` e preenche `tenantId` em criações.
  2. **Banco**: **Row Level Security** do PostgreSQL. A extensão do Prisma abre cada operação numa transação com `SELECT set_config('app.tenant_id', $1, true)`, e as políticas filtram por esse valor:

```sql
ALTER TABLE "Student" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Student" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Student"
  USING ("tenantId" = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true)::uuid);
```

- A API conecta com um usuário de banco **sem** `BYPASSRLS` e que não é dono das tabelas. Se um dia uma consulta esquecer o filtro, o banco devolve zero linhas em vez de dados de outro tenant.
- O console admin usa uma conexão separada, com papel de banco próprio, só dentro do módulo `admin`, e toda leitura é auditada (RN05).
- Testes de integração verificam o isolamento em todas as tabelas (seção 11).

### 5.2 Tipos de usuário e credenciais

| Tipo | Como entra | Escopo |
|---|---|---|
| Admin | E-mail + senha + **MFA (TOTP)** | Plataforma inteira, via console admin |
| Treinador | E-mail + senha (MFA opcional) | Seu tenant, conforme seus papéis |
| Cliente | **Link mágico + PIN** | Apenas o objeto do link (ficha ou anamnese) |

### 5.3 RBAC

- **Permissões** são strings no formato `recurso:ação[:escopo]`, definidas em código em `packages/authz`. Exemplos: `student:read:own`, `student:read:tenant`, `sheet:write:own`, `sheet:activate`, `link:create`, `anamnesis-template:manage`, `tenant:manage`, `platform:tenants:read`, `platform:exercise-library:manage`.
- **Papéis** agrupam permissões e ficam no banco, com um conjunto inicial de papéis de sistema (seed):

| Papel | Escopo | Resumo |
|---|---|---|
| `PLATFORM_ADMIN` | Plataforma | Tudo no console admin: tenants, usuários, biblioteca padrão, papéis |
| `PLATFORM_SUPPORT` | Plataforma | Leitura de tenants para suporte, sempre com motivo e auditoria |
| `TENANT_OWNER` | Tenant | Tudo dentro do tenant, incluindo usuários e configurações |
| `TRAINER` | Tenant | Clientes, anamneses, fichas e links **dos clientes sob sua responsabilidade** (`:own`) |

  No MVP o treinador que cria a conta recebe `TENANT_OWNER` + `TRAINER`. Quando houver estúdios, um treinador contratado recebe só `TRAINER`.
- **Vínculo**: `Membership (userId, tenantId, roleId)`. Admins têm `Membership` com `tenantId` nulo e papel de escopo `PLATFORM`.
- **Aplicação na API**: decorator `@RequirePermission('sheet:activate')` + `PermissionsGuard` global. A rota sem decorator é **negada por padrão**. O guard resolve as permissões dos papéis do usuário (cache em memória com TTL curto, invalidado ao alterar papéis).
- **Escopo `:own` vs `:tenant`**: o guard libera a rota; a verificação de posse fica numa *policy* por recurso (`StudentPolicy.canRead(user, student)`), com CASL como implementação sugerida. Isso cobre "treinador vê só os próprios clientes, dono vê todos".
- **Cliente fora do RBAC de usuários**: o link mágico carrega um conjunto fixo de *scopes* conforme o tipo (`sheet:view`, `session:log` para ficha; `anamnesis:view`, `anamnesis:submit` para anamnese). O `MagicLinkGuard` aplica esses scopes com o mesmo mecanismo de decorator.
- **Testes**: uma matriz papel × rota × resultado esperado é gerada a partir do catálogo e roda nos testes de integração, para qualquer permissão nova ou rota nova sem decorator quebrar o build.

## 6. Front-end (Astro + Zustand)

### 6.1 Como usar Astro num app

Astro brilha em páginas estáticas e de conteúdo; um CRM é uma aplicação interativa. A combinação recomendada:

- `output: 'static'`: o Astro gera o HTML de entrada, a landing page e as páginas públicas (login).
- O app tem **três superfícies**, cada uma uma ilha React com `client:only="react"` e roteamento client-side (TanStack Router ou React Router):
  - **Área do treinador** (`/app/*`): clientes, anamneses, fichas, biblioteca de exercícios, links, acompanhamento.
  - **Console admin** (`/admin/*`): tenants, usuários, papéis, biblioteca padrão, auditoria. Pode ficar num subdomínio próprio (`admin.`) para isolar cookies.
  - **Página do cliente** (`/l/:token`): aberta pelo link mágico. Pede o PIN e mostra a ficha ativa do cliente (tela no estilo dos apps de academia: treino da vez, exercícios, marcar séries, ajustar carga, cronômetro de descanso, concluir, histórico recente, e a aba "Avaliações" quando o cliente tem esse direito) ou o formulário de anamnese, conforme o tipo do link. É a superfície que precisa funcionar offline.
- As superfícies compartilham componentes e o `api-client`, mas são bundles separados, para a página do cliente carregar leve no celular.
- **Zustand** gerencia o estado dentro das ilhas.

### 6.2 Camadas no cliente

| Camada | Responsabilidade | Ferramenta |
|---|---|---|
| UI | Componentes e telas | React + Tailwind + shadcn/ui (sugestão) |
| Estado de UI | Filtros, modais, sessão de treino em andamento | Zustand |
| Dados do servidor | Cache, refetch, estados de carregamento | TanStack Query (sugestão; ver nota) |
| Persistência local | Dados para offline e fila de mutações | IndexedDB via Dexie |
| Rede | Chamadas HTTP tipadas | `packages/api-client` |
| Telemetria | Traces de fetch, Web Vitals, erros | `packages/telemetry` (OpenTelemetry Web) |

Nota: Zustand sozinho resolve, mas cache de dados do servidor é exatamente o que o TanStack Query faz bem. A divisão sugerida é: **Zustand para estado do cliente, TanStack Query para estado do servidor**.

Stores Zustand previstos: `authStore` (sessão de treinador/admin e permissões), `linkSessionStore` (sessão do link mágico e dados em cache), `workoutSessionStore` (treino em execução, com `persist` em IndexedDB), `anamnesisDraftStore` (rascunho da anamnese, para não perder respostas), `syncStore` (pendências, online/offline), `uiStore`.

### 6.3 PWA e offline

- Integração `@vite-pwa/astro` (Workbox) para manifest e service worker.
- Estratégias de cache: assets em **precache** (com aviso "nova versão disponível"); `GET` da ficha e exercícios em **stale-while-revalidate**; mídia em **cache-first** com limite de tamanho.
- **Fila de sincronização** (outbox) para escritas offline:
  1. Cada mutação é gravada no IndexedDB com `id` UUID gerado no cliente e um `idempotencyKey`.
  2. Ao reconectar (evento `online`, ao abrir o app, ao voltar ao primeiro plano, ou Background Sync onde houver), a fila é enviada em ordem.
  3. A API trata o `Idempotency-Key`, então reenvios não duplicam registros.
- **Conflitos**: registros de execução são *append-only* e não conflitam. Edições do treinador usam **controle otimista** com `version` (409 se desatualizado).
- Se a ficha for arquivada com registros pendentes offline, a API aceita execuções iniciadas antes do arquivamento, gravando-as na ficha em que foram feitas (cada execução carrega o `sheetId`), e recusa as posteriores. Depois da sincronização, o app baixa a nova ficha ativa.
- A sessão do link (seção 7.5) dura 30 dias, então o cliente treina offline sem precisar digitar o PIN na academia.

### 6.4 Instalação da página do cliente na tela inicial

- No iOS, o app adicionado à tela inicial tem **armazenamento separado** do Safari; uma sessão salva no navegador não chega ao app instalado.
- Por isso o `manifest` é **gerado por link** (`/v1/link/manifest.webmanifest`), com `start_url` e `scope` apontando para `/l/:token`. O app instalado abre no link certo e pede o PIN uma vez.
- Como o link é fixo por cliente (RN18), o ícone instalado continua valendo quando a ficha muda; o cliente só reinstala se o treinador revogar o link.

## 7. Back-end (NestJS)

### 7.1 Módulos

| Módulo | Responsabilidade |
|---|---|
| `auth` | Login, refresh, logout, MFA, recuperação de senha (admin e treinador) |
| `authz` | Papéis, permissões, memberships, guards e policies (RBAC) |
| `tenancy` | Criação de tenant, `TenantContext`, extensão Prisma e RLS |
| `users` | Contas de admin e treinador, perfil |
| `clients` | CRUD de clientes, modalidade e histórico de modalidade, PIN, consentimentos |
| `anamnesis` | Modelos de anamnese do tenant (versionados), respostas |
| `entitlements` | Flags de direitos de cada cliente (avaliação postural, avaliação de dobras) e o guard que as aplica |
| `assessments` | Avaliações de dobras/perimetria e postural, cálculos, fotos, evolução |
| `exercises` | Biblioteca padrão e exercícios do tenant, mídia |
| `workout-sheets` | Fichas, treinos e exercícios; ativação com arquivamento, duplicação, histórico |
| `magic-links` | Geração, revogação, validação de token + PIN, sessão do link, API pública |
| `training-logs` | Execuções e séries; treino da vez; evolução |
| `admin` | Console da plataforma: tenants, suporte com auditoria |
| `audit` | Log de auditoria (acessos a dados sensíveis, ações de admin, mudanças de papel) |
| `media` | Upload via URL pré-assinada para object storage |
| `common` | Health check, erros, idempotência, interceptors de telemetria |

### 7.2 Camadas dentro de cada módulo

`Controller` (HTTP, validação, `@RequirePermission`) → `Service` (regras de negócio, policies) → `Repository` (Prisma com contexto de tenant). Regras de negócio puras (treino da vez, ativação de ficha, bloqueio de PIN) ficam em funções de domínio sem dependência de framework, para testes unitários rápidos.

### 7.3 Pipeline de uma requisição

1. `TelemetryInterceptor` abre o span e anexa `tenant.id`, `user.role`, `link.type` (sem dados pessoais).
2. `AuthGuard` valida JWT (admin/treinador) **ou** `MagicLinkGuard` valida a sessão do link (cliente).
3. `TenantContext` fixa o `tenantId` (do membership ou do link).
4. `PermissionsGuard` checa a permissão (ou o scope do link).
5. Service aplica a policy de posse e as regras de negócio.
6. Prisma executa com `app.tenant_id` definido; RLS filtra no banco.
7. `AuditInterceptor` registra o acesso quando a rota é marcada como sensível.

### 7.4 API

- **REST + JSON**, versionada em `/v1`, documentada com `@nestjs/swagger`; o OpenAPI gera o `api-client`.
- Paginação por cursor; erros no formato RFC 9457 (Problem Details).

```
# Área do treinador (JWT + RBAC)
POST   /v1/auth/login | /refresh | /logout | /mfa/verify
POST   /v1/clients                              client:write
GET    /v1/clients?cursor=&q=                   client:read:own|tenant
PUT    /v1/clients/:id/pin                      client:pin:reset
GET    /v1/anamnesis-templates                  anamnesis-template:read
POST   /v1/clients/:id/anamneses                anamnesis:request  → cria pedido + link
GET    /v1/clients/:id/anamneses                anamnesis:read
POST   /v1/clients/:id/sheets                   sheet:write        → rascunho
GET    /v1/clients/:id/sheets?status=           sheet:read         → ativa e histórico
PUT    /v1/sheets/:id                           sheet:write
POST   /v1/sheets/:id/activate                  sheet:activate     → arquiva a anterior
POST   /v1/sheets/:id/duplicate?clientId=       sheet:write
POST   /v1/clients/:id/link                     link:create        → gera/regenera o link do cliente
DELETE /v1/links/:id                            link:revoke
PUT    /v1/clients/:id/modality                 client:write       → muda e registra (RN24)
PUT    /v1/clients/:id/entitlements             client:entitlements:write → flags (RN29)
POST   /v1/clients/:id/assessments/skinfold     assessment:write   → exige flag ligada
POST   /v1/clients/:id/assessments/posture      assessment:write   → exige flag ligada
GET    /v1/clients/:id/assessments?type=        assessment:read
POST   /v1/assessments/skinfold/preview         assessment:write   → calcula sem gravar
POST   /v1/clients/:id/sessions                 training-log:write → sessão presencial (RN25)
GET    /v1/clients/:id/progress?exerciseId=     training-log:read

# Página do cliente (link mágico + PIN)
POST   /v1/link/unlock            { token, pin } → sessão do link (7.5)
POST   /v1/link/consent                          aceite LGPD (RN20)
GET    /v1/link/sheet                            ficha ativa, treinos, treino da vez
POST   /v1/link/sessions                         (idempotente)
POST   /v1/link/sessions/:id/sets                (idempotente)
PATCH  /v1/link/sessions/:id                     concluir
GET    /v1/link/history?cursor=
GET    /v1/link/assessments                      só tipos com flag ligada (RN35)
GET    /v1/link/anamnesis                        perguntas (e respostas, se já enviada)
POST   /v1/link/anamnesis                        envio único (RN19)
GET    /v1/link/manifest.webmanifest             manifest por link

# Console admin (JWT + MFA + RBAC de plataforma)
GET    /v1/admin/tenants                         platform:tenants:read
POST   /v1/admin/tenants/:id/access  { reason }  platform:tenants:impersonate (auditado)
PUT    /v1/admin/exercise-library/:id            platform:exercise-library:manage
GET    /v1/admin/audit?tenantId=                 platform:audit:read
```

### 7.5 Autenticação

**Admin e treinador**
- Senhas com **argon2id**.
- **Access token JWT** curto (15 min) com `sub`, `tenantId` e ids dos papéis; **refresh token** opaco e rotativo em cookie `httpOnly; Secure; SameSite=Lax`, com hash no banco e detecção de reuso.
- **MFA TOTP obrigatório para admins**, opcional para treinadores.
- Implementação própria com `@nestjs/passport`. Alternativa gerenciada (Auth0, Clerk, Firebase Auth) economiza tempo, mas adiciona custo por usuário e dependência externa.

**Link mágico (token + PIN)**
- URL `https://app.personallife.com.br/l/<token>` (domínio a confirmar), token aleatório de **pelo menos 128 bits** (32 bytes base64url, `crypto.randomBytes`). O banco guarda só o **hash SHA-256**.
- O **PIN** de 6 dígitos é do cliente, guardado com **argon2id**. Sozinho, nenhum dos dois dá acesso: vazar o link (ex.: print do WhatsApp) não basta, e o PIN sem o link não serve para nada.
- `POST /v1/link/unlock` valida token + PIN e devolve uma **sessão do link**: JWT de 30 dias com `linkId`, `linkVersion`, `tenantId`, `clientId`, `scopes`. A cada requisição o guard confere se o link continua válido e na mesma versão, então revogar ou trocar o PIN derruba as sessões na hora.
- Bloqueio após 5 tentativas erradas por cliente (RN15), rate limit por IP, atraso progressivo e evento de telemetria/alerta em picos de falha.
- `Referrer-Policy: no-referrer` e `Cache-Control: no-store` nas respostas do link, para o token não vazar.
- Risco aceito: quem tiver link **e** PIN acessa aquele objeto. Mitigado pelo escopo mínimo, revogação e aviso ao treinador.

## 8. Modelo de dados (Prisma, esboço)

```prisma
enum RoleScope     { PLATFORM TENANT }
enum ClientStatus  { ACTIVE INACTIVE }
enum SheetStatus   { DRAFT ACTIVE ARCHIVED }
enum LinkType      { CLIENT ANAMNESIS }   // CLIENT = link fixo da ficha (RN18)
enum Plan          { FREE START PRO STUDIO }
enum AnamnesisStatus { PENDING SUBMITTED EXPIRED }
enum ClientModality { PRESENCIAL CONSULTORIA HIBRIDO }
enum SessionRecorder { CLIENT_LINK TRAINER }
enum SessionMode     { IN_PERSON SELF_GUIDED }
enum Sex             { MALE FEMALE }
enum Entitlement     { POSTURE_ASSESSMENT SKINFOLD_ASSESSMENT }
enum AssessmentType  { SKINFOLD POSTURE }

model Tenant {
  id        String   @id @default(uuid())
  name      String
  plan      Plan     @default(FREE)        // seção 1.3
  createdAt DateTime @default(now())
  members   Membership[]
}

model User {                               // admin ou treinador (cliente não é User)
  id           String       @id @default(uuid())
  email        String       @unique
  passwordHash String
  name         String
  mfaSecret    String?                     // cifrado
  memberships  Membership[]
  createdAt    DateTime     @default(now())
}

model Role {
  id          String           @id @default(uuid())
  key         String                       // PLATFORM_ADMIN, TRAINER...
  scope       RoleScope
  tenantId    String?                      // null = papel de sistema
  system      Boolean          @default(false)
  permissions RolePermission[]
  @@unique([tenantId, key])
}

model RolePermission {
  roleId     String
  role       Role   @relation(fields: [roleId], references: [id])
  permission String                         // do catálogo em packages/authz
  @@id([roleId, permission])
}

model Membership {
  id       String  @id @default(uuid())
  userId   String
  user     User    @relation(fields: [userId], references: [id])
  tenantId String?                          // null para admins da plataforma
  tenant   Tenant? @relation(fields: [tenantId], references: [id])
  roleId   String
  @@unique([userId, tenantId, roleId])
}

model Client {                             // cliente/aluno, sem conta (RN03)
  id                String       @id @default(uuid())
  tenantId          String
  trainerId         String                 // User responsável (policy :own)
  name              String
  phone             String?
  birthDate         DateTime?
  sex               Sex?                   // usado na equação das dobras (RN32)
  goal              String?
  status            ClientStatus @default(ACTIVE)
  pinHash           String?                // argon2id (RN14)
  pinFailedAttempts Int          @default(0)
  pinLockedUntil    DateTime?
  modality          ClientModality         // RN23
  modalityHistory   ClientModalityChange[]
  entitlements      ClientEntitlement[]
  consentAt         DateTime?              // RN20
  version           Int          @default(1)
  deletedAt         DateTime?
  @@index([tenantId, trainerId, status])
}

model ClientModalityChange {              // histórico de modalidade (RN24)
  id        String         @id @default(uuid())
  tenantId  String
  clientId  String
  client    Client         @relation(fields: [clientId], references: [id])
  from      ClientModality?
  to        ClientModality
  changedBy String
  changedAt DateTime       @default(now())
}

model ClientEntitlement {                 // flags de direitos (RN29)
  clientId  String
  client    Client      @relation(fields: [clientId], references: [id])
  tenantId  String
  feature   Entitlement
  enabled   Boolean     @default(false)
  changedBy String
  changedAt DateTime    @default(now())
  @@id([clientId, feature])
}

model Assessment {                         // cabeçalho comum (RN34)
  id          String         @id @default(uuid())
  tenantId    String
  clientId    String
  trainerId   String
  type        AssessmentType
  performedAt DateTime
  notes       String?
  skinfold    SkinfoldAssessment?
  posture     PostureAssessment?
  createdAt   DateTime       @default(now())
  @@index([tenantId, clientId, type, performedAt])
}

model SkinfoldAssessment {                 // dobras + perimetria (RN31, RN32)
  assessmentId   String     @id
  assessment     Assessment @relation(fields: [assessmentId], references: [id])
  protocol       String     // "JP7_SIRI"
  formulaVersion Int        // versão do cálculo em packages/assessments
  sex            Sex        // copiado do cliente na data
  ageYears       Int
  heightCm       Decimal
  weightKg       Decimal
  targetFatPct   Decimal    // 15 (homem) / 25 (mulher) por padrão
  folds          Json       // { chest, triceps, midaxillary, subscapular, thigh,
                            //   suprailiac, abdominal, biceps, supraspinale, calf } em mm
  girths         Json       // { armRelaxed, armFlexed, forearm, chest, waist, hip,
                            //   thigh, calf } em cm
  // resultados gravados no momento da avaliação
  sumFoldsMm     Decimal
  bodyDensity    Decimal
  fatPct         Decimal
  fatMassKg      Decimal
  leanMassKg     Decimal
  idealWeightKg  Decimal
}

model PostureAssessment {                  // RN33
  assessmentId String     @id
  assessment   Assessment @relation(fields: [assessmentId], references: [id])
  checklistVersion Int
  findings     Json       // [{ view: ANTERIOR|POSTERIOR|LATERAL_R|LATERAL_L,
                          //    deviation: "HEAD_FORWARD", severity: MILD|MODERATE|SEVERE,
                          //    note }]
  photoKeys    String[]   // objetos no storage (URLs assinadas na leitura)
}

model AnamnesisTemplate {                  // perguntas configuráveis por tenant
  id        String   @id @default(uuid())
  tenantId  String?                        // null = modelo padrão da plataforma
  name      String
  version   Int
  schema    Json                           // seções, perguntas, tipos, obrigatoriedade, showIf (seção 8.4)
  @@unique([tenantId, name, version])
}

model Anamnesis {                          // pedido e resposta (RN19)
  id              String          @id @default(uuid())
  tenantId        String
  clientId        String
  templateId      String
  templateVersion Int
  status          AnamnesisStatus @default(PENDING)
  answers         Json?                    // dado sensível
  submittedAt     DateTime?
  expiresAt       DateTime
  @@index([tenantId, clientId])
}

model Exercise {                           // seção 8.3
  id               String   @id @default(uuid())
  tenantId         String?                // null = biblioteca padrão
  name             String
  category         String?                // força, alongamento, cardio...
  level            String?                // iniciante, intermediário, avançado
  force            String?                // empurrar, puxar, estático
  mechanic         String?                // composto, isolado
  equipment        String?
  primaryMuscles   String[]
  secondaryMuscles String[]
  instructions     String[]               // passos
  mediaUrl         String?                // mídia própria (a base não traz imagens)
  source           String?                // "free-exercise-db-ptbr"
  sourceId         String?                // id na base de origem
  @@unique([source, sourceId])
  @@index([tenantId, category])
}

model WorkoutSheet {                       // ficha (RN07-RN12)
  id           String      @id @default(uuid())
  tenantId     String
  clientId     String
  trainerId    String
  name         String
  goal         String?
  status       SheetStatus @default(DRAFT)
  activatedAt  DateTime?
  archivedAt   DateTime?
  validUntil   DateTime?
  copiedFromId String?
  workouts     Workout[]
  version      Int         @default(1)
  createdAt    DateTime    @default(now())
  @@index([tenantId, clientId, status])
}

model Workout {                            // treino A, B, C...
  id       String            @id @default(uuid())
  tenantId String
  sheetId  String
  sheet    WorkoutSheet      @relation(fields: [sheetId], references: [id], onDelete: Cascade)
  name     String
  order    Int
  items    WorkoutExercise[]
  @@unique([sheetId, order])
}

model WorkoutExercise {                    // N exercícios por treino
  id          String  @id @default(uuid())
  tenantId    String
  workoutId   String
  workout     Workout @relation(fields: [workoutId], references: [id], onDelete: Cascade)
  exerciseId  String
  order       Int
  sets        Int
  reps        String                       // "8-12", "até a falha"
  load        String?                      // "20kg", "RPE 8"
  restSeconds Int?
  notes       String?
}

model MagicLink {                          // RN13-RN19; ficha resolvida na leitura (RN18)
  id          String    @id @default(uuid())
  tenantId    String
  clientId    String
  type        LinkType
  anamnesisId String?                      // quando type = ANAMNESIS
  tokenHash   String    @unique            // SHA-256
  version     Int       @default(1)        // incrementa ao revogar/trocar PIN
  expiresAt   DateTime?
  revokedAt   DateTime?
  lastUsedAt  DateTime?
  createdById String
  createdAt   DateTime  @default(now())
  @@index([tenantId, clientId, type])
  // + índice único parcial: um link CLIENT válido por cliente
}

model TrainingSession {
  id              String    @id            // UUID gerado no cliente (offline)
  tenantId        String
  clientId        String
  sheetId         String
  workoutId       String
  startedAt       DateTime
  finishedAt      DateTime?
  perceivedEffort Int?
  recordedBy      SessionRecorder          // RN25
  recordedById    String                   // userId ou linkId
  mode            SessionMode              // presencial ou sozinho
  sets            SetLog[]
  @@index([tenantId, clientId, startedAt])
  @@index([sheetId, finishedAt])
}

model SetLog {
  id         String          @id           // UUID gerado no cliente
  tenantId   String
  sessionId  String
  session    TrainingSession @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  exerciseId String
  setNumber  Int
  reps       Int?
  loadKg     Decimal?
  done       Boolean         @default(true)
  loggedAt   DateTime
}

model AuditLog {
  id        String   @id @default(uuid())
  tenantId  String?
  actorType String                          // USER | MAGIC_LINK | SYSTEM
  actorId   String
  action    String                          // "anamnesis.read", "admin.tenant.access"
  targetId  String?
  reason    String?
  traceId   String?                         // liga com a telemetria
  createdAt DateTime @default(now())
  @@index([tenantId, createdAt])
}

model IdempotencyKey {
  key       String   @id
  tenantId  String
  scope     String                          // userId ou linkId
  response  Json
  createdAt DateTime @default(now())
}
```

As relações de `Client`, `User` e `Tenant` foram omitidas para encurtar o esboço.

**Regras garantidas no banco (migrations SQL)**
- Uma ficha ativa por cliente (RN08), com índice único parcial (o Prisma ainda não declara esse tipo no schema):

```sql
CREATE UNIQUE INDEX one_active_sheet_per_client
  ON "WorkoutSheet" ("clientId") WHERE status = 'ACTIVE';
```

- Políticas RLS em todas as tabelas com `tenantId` (seção 5.1). Tabelas com `tenantId` nulo para registros da plataforma (`Exercise`, `AnamnesisTemplate`) usam a política `tenantId IS NULL OR tenantId = current_setting(...)` só para leitura.
- `tenantId` aparece também nas tabelas filhas (`Workout`, `SetLog`...) de propósito: a RLS não depende de joins.

**Modalidade e execuções (RN25)**: o serviço de `training-logs` valida a combinação. Cliente de consultoria só aceita `recordedBy = CLIENT_LINK` e `mode = SELF_GUIDED`; presencial e híbrido aceitam os dois registradores. A validação usa a modalidade vigente na data de início da execução, consultando `ClientModalityChange`, para que registros offline enviados depois de uma mudança de modalidade não sejam recusados.

**Ativação de ficha**: numa transação, arquiva a ativa atual e ativa a nova; o índice impede duas ativas se houver concorrência.

**Treino da vez (RN21)**: calculado na leitura a partir da última execução concluída da ficha.

**Histórico**: fichas arquivadas são imutáveis, então o histórico mostra exatamente o que foi prescrito na época. Anamneses guardam a versão do modelo usado.

### 8.1 Cálculo da avaliação de dobras cutâneas

**Conferido com as fórmulas do arquivo original da planilha de referência** (.xlsx): as equações abaixo são as mesmas das células, e os resultados batem até a última casa decimal. A planilha calcula para os dois sexos lado a lado; o app usa o sexo do cadastro.

Na planilha, o Siri aparece como `(4,95 / DC − 4,5) × 100`, que é a mesma conta de `495 / DC − 450`. As abas Plan2 e Plan3 estão vazias, e o valor 1622 é um número digitado solto, sem fórmula e sem uso em nenhum cálculo.

Atenção: na planilha, os rótulos "Homem" e "Mulher" dos dois blocos de **peso ideal** estão trocados. O cálculo está certo (homem usa a massa magra masculina com alvo de 15%, mulher a feminina com 25%) e é ele que o app segue.

**Protocolo**: Jackson & Pollock, 7 dobras.
`S` = soma de peitoral + axilar média + tríceps + subescapular + abdominal + supra-ilíaca + coxa (mm). `I` = idade em anos.

| Passo | Homem | Mulher |
|---|---|---|
| Densidade corporal (DC) | `1,112 − 0,00043499·S + 0,00000055·S² − 0,00028826·I` | `1,097 − 0,00046971·S + 0,00000056·S² − 0,00012828·I` |
| % de gordura (Siri) | `495 / DC − 450` | `495 / DC − 450` |
| Gordura absoluta (kg) | `peso · %G / 100` | idem |
| Massa magra (kg) | `peso − gordura absoluta` | idem |
| Peso ideal (kg) | `massa magra / (1 − 0,15)` | `massa magra / (1 − 0,25)` |

- O peso ideal usa um percentual de gordura alvo de **15% para homens e 25% para mulheres**, como na planilha. No app esse alvo é guardado em cada avaliação (`targetFatPct`), com esses valores como padrão do tenant, para o treinador poder ajustar.
- Bíceps, supra-espinhal e panturrilha são coletados (estão na planilha) mas não entram no protocolo de 7 dobras. Ficam gravados para outros protocolos no futuro (ex.: Guedes, Petroski, Faulkner), que entrariam como novos valores de `protocol`.
- Cálculo em precisão total; arredondamento para 2 casas só na exibição (a planilha mostra DC com 2 casas, mas calcula com o valor completo).
- As perimetrias são registradas e acompanhadas na evolução; a planilha não faz cálculos com elas.

**Teste de referência** (valores da planilha, sem dados pessoais): 34 anos, 52 kg, dobras peitoral 5, tríceps 7, axilar 3, subescapular 5, coxa 10, supra-ilíaca 3, abdominal 11 (S = 44).

| Resultado | Homem | Mulher |
|---|---|---|
| DC | 1,0841 | 1,0731 |
| % gordura | 6,59 | 11,30 |
| Gordura absoluta | 3,43 kg | 5,88 kg |
| Massa magra | 48,57 kg | 46,12 kg |
| Peso ideal | 57,15 kg | 61,50 kg |

Esse caso vira teste unitário em `packages/assessments` e cenário BDD, para nenhuma mudança de código alterar os resultados sem querer.

### 8.2 PostgreSQL ou NoSQL

Reavaliado a pedido. **Recomendação: manter PostgreSQL**, usando colunas `JSONB` onde o dado é flexível.

| Critério | PostgreSQL | NoSQL de documentos (MongoDB, Firestore, DynamoDB) |
|---|---|---|
| Natureza dos dados | Fortemente relacional: tenant → cliente → ficha → treino → exercício → execução → série | Exige duplicar dados ou fazer "joins" na aplicação |
| Regras críticas | Uma ficha ativa por cliente garantida por índice único parcial e transação | Precisa de lógica na aplicação; transações existem (Mongo), mas sem índice parcial equivalente no Firestore/DynamoDB |
| Multi-tenancy | **Row Level Security** nativa: o banco bloqueia acesso entre tenants | Nenhum dos três tem RLS equivalente para backend; isolamento só na aplicação |
| Prisma | Suporte completo, incluindo migrations | MongoDB tem suporte, mas sem Prisma Migrate e com relações emuladas; Firestore e DynamoDB não são suportados |
| Relatórios e evolução | SQL com agregações, janelas e índices | Agregações mais limitadas ou banco analítico à parte |
| Dados flexíveis | `JSONB` indexável (anamnese, achados posturais, dobras e perimetrias) | Ponto forte natural |
| Offline | Resolvido pela fila de sincronização do PWA, independe do banco | Firestore tem offline nativo, mas exigiria trocar NestJS + Prisma pelo SDK do Firebase no cliente |
| Custo e escala | Uma instância pequena atende muitos milhares de clientes | Escala horizontal maior, desnecessária neste volume |

O que puxa para NoSQL neste produto (formulários variáveis, achados posturais, protocolos de dobras diferentes) já está coberto por `JSONB`, sem abrir mão das garantias acima. Por isso o modelo usa `Json` em `Anamnesis.answers`, `PostureAssessment.findings`, `SkinfoldAssessment.folds` e `girths`.

NoSQL faz sentido como **complemento**, não como banco principal: Redis (contêiner no Fly ou Upstash) para cache, rate limit e bloqueio de PIN quando houver várias instâncias da API; e o backend de telemetria, que já é um armazenamento próprio. Reavaliar se surgir uma necessidade de escala ou de dados sem estrutura que o PostgreSQL não atenda.

### 8.3 Biblioteca padrão de exercícios

**Escolha**: [gugeldev/exercicios-bd-ptbr](https://github.com/gugeldev/exercicios-bd-ptbr), em vez de [ExerciseDB](https://github.com/ExerciseDB/exercisedb-api).

| Critério | exercicios-bd-ptbr | ExerciseDB |
|---|---|---|
| Idioma | Português (versão totalmente traduzida) | Inglês |
| Volume | 800+ exercícios | 11.000+ exercícios |
| Mídia | Não inclui imagens (só caminhos; ficaram de fora por direitos autorais) | 20.000+ imagens, 15.000+ vídeos, GIFs |
| Formato | Arquivos JSON estáticos | API hospedada |
| Licença | Dados em **CC0** (domínio público), uso comercial livre | Código AGPL-3.0; uso dos dados e mídia por termos de uso e planos pagos, não confirmados na página |
| Dependência | Nenhuma: os dados ficam no nosso banco | Serviço externo em tempo de execução, com limites de uso |
| Offline | Funciona, os dados vêm da nossa API | Mídia e dados dependem da API deles |

Motivos: português pronto, licença sem restrição para um produto comercial, nenhuma dependência externa em produção e 800 exercícios bastam para o MVP. A falta de imagens é a principal perda; fica como ponto em aberto (seção 14).

**Importação**
- Script de seed (`prisma/seeds/exercises.ts`) lê o JSON totalmente traduzido, mapeia os campos para `Exercise` (`tenantId = null`, `source = "free-exercise-db-ptbr"`, `sourceId` = id original) e faz *upsert* por `(source, sourceId)`, para poder reimportar versões novas sem duplicar.
- Os grupos musculares e equipamentos são normalizados para listas fixas (enums no `packages/contracts`), usadas nos filtros.
- O admin pode editar ou desativar exercícios da base padrão no console; cada tenant pode criar os seus.
- Guardar o crédito à origem (free-exercise-db e a tradução) na página "Sobre", mesmo que a CC0 não exija.

### 8.4 Modelo padrão de anamnese

Um **modelo único** da plataforma (`AnamnesisTemplate` com `tenantId = null`), que cada tenant pode copiar e ajustar. As seções condicionais usam um campo `showIf` no schema.

| Seção | Conteúdo | Para quem |
|---|---|---|
| 1. PAR-Q+ | As perguntas gerais de prontidão para atividade física do PAR-Q+ (sim/não), com as perguntas de acompanhamento quando houver "sim" | Todos |
| 2. Histórico de saúde | Doenças diagnosticadas, medicamentos, cirurgias, lesões, dores atuais, gestação, liberação médica | Todos |
| 3. Objetivos | Objetivo principal e secundários, prazo, experiência com treino | Todos |
| 4. Rotina | Sono, trabalho, nível de atividade atual, disponibilidade semanal, hábitos (fumo, álcool) | Todos |
| 5. Treino a distância | Onde vai treinar (academia, casa, ar livre), equipamentos disponíveis, dias e horários, experiência treinando sozinho, como prefere receber orientações | Só `CONSULTORIA` e `HIBRIDO` (`showIf: { modality: [CONSULTORIA, HIBRIDO] }`) |

- RN38. Qualquer "sim" no PAR-Q+ marca a anamnese com **alerta de liberação médica**, visível para o treinador na ficha do cliente; o treinador decide como seguir.
- A seção condicional usa a modalidade do cliente na data do pedido; ela é gravada no pedido para o formulário não mudar se a modalidade mudar depois.
- Usar a versão oficial do PAR-Q+ em português e conferir os termos de uso no site oficial do PAR-Q+ antes de publicar (o questionário é de uso livre com crédito, mas não deve ser alterado).

### 8.5 Checklist postural padrão

Lista padrão de desvios, por vista, usada na avaliação postural (RN33). Fica versionada (`checklistVersion`) e o admin pode ampliar.

| Vista | Desvios |
|---|---|
| Anterior | Cabeça inclinada ou rodada, ombro elevado, joelho valgo, joelho varo, pé plano, pé cavo |
| Posterior | Ombro elevado, escápula alada, escoliose, desnível pélvico, joelho valgo/varo, calcâneo valgo/varo |
| Lateral (direita e esquerda) | Cabeça anteriorizada, ombros protusos, hipercifose torácica, hiperlordose lombar, retificação lombar, pelve em anteversão, pelve em retroversão, joelho hiperestendido (recurvato) |

Cada achado tem grau (leve, moderado, acentuado) e observação livre; fotos por vista são opcionais.

## 9. Segurança e LGPD

- **Dados sensíveis**: respostas de anamnese, avaliações (composição corporal e fotos posturais) e observações de saúde. Base legal: consentimento específico do cliente, dado na primeira abertura de um link (RN20).
- `Anamnesis.answers` e `mfaSecret` são **cifrados na aplicação** (envelope encryption: chave mestra em `fly secrets`, chaves de dados por tenant; seção 12.3), além da criptografia em repouso do banco.
- Toda leitura de anamnese e todo acesso de admin a um tenant geram `AuditLog`.
- Direitos do titular: exportar dados do cliente (JSON) e excluir/anonimizar sob pedido; soft delete com rotina de anonimização definitiva.
- A página do cliente mostra só o necessário; contato e dados de outros objetos ficam só na área do treinador.
- Rate limit (`@nestjs/throttler`), Helmet, CORS restrito, validação de todos os DTOs, segredos no gerenciador de segredos da nuvem.
- Telemetria sem dados pessoais (RC05): processador no Collector remove atributos proibidos como segunda barreira.
- Banco em região brasileira simplifica a conversa sobre transferência internacional.

## 10. Telemetria e observabilidade

Padrão: **OpenTelemetry** em todas as pontas, exportando por **OTLP**, para não amarrar a um fornecedor.

**Coleta**
- **API**: `@opentelemetry/sdk-node` com auto-instrumentação de HTTP, NestJS e PostgreSQL, mais `@prisma/instrumentation` para spans de consultas.
- **PWA**: OpenTelemetry Web com instrumentação de `fetch` (propaga `traceparent`, então um clique no celular aparece no mesmo trace que a consulta no banco), Web Vitals (LCP, INP, CLS) e erros JavaScript. Eventos do PWA ficam em buffer no IndexedDB quando offline e sobem com a sincronização.
- **Logs**: `pino` em JSON, com `traceId` e `spanId` em cada linha.
- **OpenTelemetry Collector**: recebe tudo, aplica amostragem (100% de erros, ~10% do resto ao crescer), remove atributos proibidos e envia ao backend escolhido.

**Atributos padrão**: `tenant.id`, `user.role`, `link.type`, `app.version`, `deployment.environment`. Nunca nome, telefone, e-mail, PIN, token ou respostas.

**Métricas**
- Técnicas: taxa, erros e latência por rota (RED); pool de conexões; duração de consultas; cold starts.
- Do PWA: Web Vitals por superfície; tamanho da fila de sincronização; falhas de sincronização.
- De segurança: falhas de PIN, bloqueios, links revogados usados, acessos de admin.
- De produto: links abertos, anamneses respondidas, treinos concluídos por dia, clientes ativos por tenant.

**SLOs iniciais e alertas**: disponibilidade 99,5%; API p95 < 300 ms; sincronização bem-sucedida > 99%. Alertas por queima de orçamento de erro, pico de falhas de PIN e erro de migração.

**Backend de observabilidade**: **Grafana Cloud** (Tempo, Loki, Prometheus/Mimir), que tem plano gratuito e independe da nuvem. O Fly.io também expõe métricas Prometheus das Machines, que entram no mesmo Grafana. **Sentry** é opcional para agrupar erros com source maps.

**Auditoria não é telemetria**: o `AuditLog` fica no banco, com retenção própria, e guarda o `traceId` para cruzar com os traces.

## 11. Esteira de testes e CI/CD

Ferramenta de CI: **GitHub Actions**, com Turborepo rodando só o que foi afetado.

### 11.1 Tipos de teste

| Tipo | O que cobre | Ferramenta | Quando roda |
|---|---|---|---|
| **Unitário** | Regras de domínio (treino da vez, ativação, bloqueio de PIN), policies, matriz de permissões, componentes React, stores | Vitest, Testing Library, fast-check (testes de propriedade) | Todo PR |
| **Integração** | API + banco real: repositórios, migrations, **isolamento de tenant e RLS em todas as tabelas**, matriz papel × rota, idempotência | Vitest + Supertest + Testcontainers (PostgreSQL) | Todo PR |
| **Comportamento (BDD)** | Regras de negócio escritas em Gherkin em português, uma feature por grupo de RN, rodando contra a API | Cucumber.js (`# language: pt`) | Todo PR |
| **E2E** | Fluxos completos no navegador: cadastro do treinador, ficha, link + PIN, treino offline e sincronização, anamnese, console admin; viewports móveis; WebKit para simular iPhone; acessibilidade com axe | Playwright | Smoke em todo PR (ambiente de preview); suíte completa no merge para `main` |
| **Carga** | Pico de academia (18h às 20h), rajada de sincronização, login e unlock sob carga, com limites de p95 e taxa de erro | k6 | Smoke em `main`; completo toda noite em staging e antes de cada release |
| **Exploratório** | Problemas que nenhum script prevê: usabilidade na academia, conexão instável, interrupções | Sessões guiadas por *charters*, com relatório em `tests/exploratory/`; apoio automatizado com fuzzing da API pelo OpenAPI (Schemathesis) | Fuzzing toda noite; sessão humana antes de cada release |

Sobre o exploratório: por definição ele é feito por uma pessoa investigando o app. A parte que dá para automatizar é o apoio (ambiente de preview por PR, fuzzing da API, gravação de traces do Playwright) e o registro: cada sessão gera um relatório e os bugs encontrados viram testes automatizados nas outras camadas.

Exemplo de feature BDD:

```gherkin
# language: pt
Funcionalidade: Ficha ativa única
  Cenário: Ativar nova ficha arquiva a anterior
    Dado que o cliente "Ana" tem a ficha "Hipertrofia" ativa
    Quando o treinador ativa a ficha "Força" para "Ana"
    Então a ficha "Força" fica ativa
    E a ficha "Hipertrofia" fica arquivada no histórico
```

### 11.2 Estágios da esteira

```mermaid
flowchart LR
  PR[Pull request] --> S[Lint, typecheck, segurança]
  S --> U[Unitários]
  U --> I[Integração + RLS + RBAC]
  I --> B[BDD]
  B --> Bu[Build das imagens]
  Bu --> P[Preview + E2E smoke]
  P --> M[Merge em main]
  M --> St[Deploy staging + migrations]
  St --> E[E2E completo + k6 smoke]
  E --> A{Aprovação manual}
  A --> Pr[Produção]
  N[Noturno] --> L[k6 completo + fuzzing]
```

- **Segurança no pipeline**: auditoria de dependências, CodeQL, detecção de segredos (gitleaks).
- **Contrato**: diff do OpenAPI no PR; mudança que quebra cliente antigo falha o build (PWAs instalados podem ficar desatualizados).
- **Cobertura mínima** sugerida: 80% nas regras de domínio e policies; o resto sem meta rígida.
- **Migrations**: `prisma migrate deploy` antes da nova versão da API, sempre compatíveis com a versão anterior (expandir, migrar, contrair).
- **Ambientes**: `local` (Docker Compose com Postgres e Collector), `preview` por PR (app Fly temporário com Postgres efêmero), `staging` e `produção` (Fly.io, região `gru`).
- **Deploy**: `flyctl deploy` no GitHub Actions; migrations pelo `release_command`.
- **Banco**: job agendado de teste de restauração do backup (seção 12.2).

## 12. Nuvem: Fly.io com PostgreSQL próprio

**Decidido**: hospedagem no **Fly.io**, com o PostgreSQL rodando num contêiner próprio (não no Postgres gerenciado do Fly). A comparação feita antes está no fim desta seção, como registro.

### 12.1 Topologia

```mermaid
flowchart LR
  U[Navegador / PWA] --> CF[CDN: front estático]
  U --> Edge[Fly Proxy, TLS]
  subgraph Fly["Fly.io, região gru (São Paulo)"]
    Edge --> API1[API NestJS, Machine 1]
    Edge --> API2[API NestJS, Machine 2]
    API1 & API2 -- rede privada --> PGB[PgBouncer]
    PGB --> PG[(PostgreSQL + volume)]
    PG -. réplica opcional .-> PGR[(PostgreSQL réplica + volume)]
    API1 & API2 --> OC[OTel Collector]
  end
  PG -- WAL contínuo + backup diário --> S3[(Object storage: Tigris ou externo)]
  API1 & API2 --> S3m[(Object storage: mídia e fotos)]
  OC --> Graf[(Grafana Cloud)]
```

| Peça | Como fica no Fly.io |
|---|---|
| API | App `crm-api`, imagem Docker do NestJS, no mínimo 2 Machines em `gru`; auto stop/start pode ficar ligado em staging, mas em produção manter 1 sempre ativa para evitar cold start |
| Banco | App `crm-db` separado, imagem oficial `postgres` (ou `postgres-flex` do Fly, que já traz repmgr para réplica), com **volume** dedicado; sem IP público, acessível só pela rede privada do Fly |
| Pool de conexões | PgBouncer em modo *transaction* na frente do banco. Compatível com a RLS porque o `set_config('app.tenant_id', ..., true)` vale só dentro da transação (seção 5.1) |
| Migrations | `release_command` do `fly.toml` roda `prisma migrate deploy` antes de liberar a nova versão |
| Front estático | Cloudflare Pages (recomendado, CDN grátis) ou um app Fly servindo os arquivos |
| Object storage | Tigris (integrado ao Fly, compatível com S3) para mídia, fotos posturais e backups; ou outro S3 fora do Fly para os backups |
| Segredos | `fly secrets` (inclui `DATABASE_URL`, chaves JWT e a chave mestra de cifragem) |
| Telemetria | OTel Collector como app no Fly, exportando para Grafana Cloud. O Fly também expõe métricas Prometheus das Machines, que entram no mesmo Grafana |
| Preview por PR | App Fly temporário por PR (GitHub Action de review apps), com um Postgres efêmero em contêiner e seed de dados de teste; destruído ao fechar o PR |

### 12.2 O que passa a ser responsabilidade nossa (banco não gerenciado)

Rodar o próprio Postgres é mais barato e dá controle total, mas tudo que um banco gerenciado faria vira tarefa do time. Isso entra na fase 0 do roteiro:

1. **Backup e recuperação**: o volume do Fly fica num único servidor físico e os snapshots automáticos do volume têm retenção curta; não servem como único backup. Usar **WAL-G** ou **pgBackRest** com envio contínuo de WAL e backup base diário para object storage, o que permite **recuperar a qualquer ponto no tempo**. Guardar uma cópia fora do Fly (outro provedor S3) para não depender de um único fornecedor.
2. **Teste de restauração**: um job agendado restaura o backup mais recente num contêiner temporário e roda checagens básicas (contagem de linhas, últimas execuções). Backup sem restauração testada não conta.
3. **Alta disponibilidade**: no começo, uma instância só com RPO de minutos (pelo WAL) e RTO de algumas horas (restauração). Quando houver clientes pagantes, adicionar uma réplica em outro volume com failover (repmgr, que já vem no `postgres-flex`, ou Patroni).
4. **Atualizações**: patches de versão menor do PostgreSQL aplicados mensalmente; upgrade de versão maior planejado (pg_upgrade ou dump/restore) e testado em staging.
5. **Monitoramento do banco**: `postgres_exporter` enviando ao Grafana: espaço em disco do volume, conexões, replicação, consultas lentas (`pg_stat_statements`), idade do último backup. Alertas para disco acima de 80% e backup com mais de 24 h.
6. **Segurança**: banco sem IP público, TLS na conexão, usuário da aplicação sem `BYPASSRLS` e sem ser dono das tabelas (como na seção 5.1), senha do superusuário só em `fly secrets`.
7. **Capacidade**: o volume é criado com tamanho fixo e pode ser aumentado depois. Começar com folga e acompanhar o crescimento (fotos posturais vão para o object storage, não para o banco).

### 12.3 Impactos em outras seções

- **Cifragem da anamnese e das avaliações (seção 9)**: o Fly não tem um KMS como o dos grandes provedores. Proposta: a **chave mestra** fica em `fly secrets` e cifra chaves de dados por tenant (envelope encryption feito pela aplicação). Se no futuro for preciso KMS gerenciado, dá para usar um externo (ex.: AWS KMS) sem mudar o modelo.
- **Testes de carga (seção 11)**: rodar o k6 contra o staging no Fly, na mesma região, para medir o banco próprio também.
- **Redis (seção 8.2)**: se precisar, pode ser um contêiner Redis no Fly ou o Redis gerenciado oferecido pelo Fly (Upstash).
- **LGPD**: com API, banco e backups na região `gru`, os dados ficam no Brasil. Se a cópia externa de backup ficar fora do país, registrar isso na política de privacidade.

Detalhes do Fly.io (nomes de região, retenção de snapshots, preços, Tigris e Upstash) mudam com frequência; conferir na documentação atual antes de configurar.

### 12.4 Registro: comparação feita antes da decisão

| Opção | Prós | Contras |
|---|---|---|
| Google Cloud (Cloud Run + Cloud SQL) | Banco gerenciado, KMS integrado, região São Paulo | Custo fixo do Cloud SQL; mais configuração |
| AWS / Azure | Ecossistema completo, região Brasil | Mais configuração e custo |
| **Fly.io + Postgres próprio** (escolhido) | Deploy simples de contêiner, região São Paulo, custo baixo, controle total do banco | Backup, alta disponibilidade e atualizações do banco ficam com o time |
| Render / Railway | Quase zero DevOps | Sem região no Brasil |

## 13. Roteiro sugerido

| Fase | Entregas |
|---|---|
| 0. Fundação | Monorepo, esteira com todos os estágios (mesmo com poucos testes), Docker Compose, Prisma + RLS, tenancy, RBAC, auth de treinador e admin, OpenTelemetry ponta a ponta, shell do PWA, apps no Fly.io (API, banco, Collector), PgBouncer, backup contínuo com teste de restauração e alertas do banco |
| 1. Clientes | CRUD de clientes, PIN, consentimento, console admin básico (tenants, usuários) |
| 2. Anamnese | Modelos versionados, link de anamnese, formulário do cliente, cifragem e auditoria |
| 2b. Avaliações | Flags de direitos por cliente, avaliação de dobras com o cálculo da planilha e teste de referência, avaliação postural com fotos, evolução |
| 3. Fichas | Importação da base de exercícios (seção 8.3), fichas com N treinos e N exercícios, ativação com arquivamento, duplicação, histórico |
| 4. Página do cliente | Link fixo do cliente com PIN, treino da vez, controles de execução, offline e sincronização, instalação na tela inicial |
| 5. Acompanhamento | Histórico de execuções, evolução de carga, painel do treinador, dashboards de produto |
| Depois | Agenda, pagamentos (ex.: Pix via gateway), push, avaliação física, interface para estúdios com vários treinadores |

Telemetria, RBAC, multi-tenancy e a esteira entram na fase 0 de propósito: são caros de adicionar depois.

## 14. Decisões registradas e pontos em aberto

**Decididas**: PWA; foco inicial em clientes e treinos; Node + TypeScript, NestJS, Astro, Zustand, Prisma; multi-tenant desde o início; três tipos de usuário (admin, treinador, cliente); cliente com três modalidades (presencial, consultoria, híbrido); RBAC; cliente sem conta, acessando por links mágicos de ficha e anamnese protegidos por token e senha; uma ficha ativa por cliente, com histórico; ficha com N treinos e treino com N exercícios; telemetria para observabilidade; esteira com testes unitários, integração, comportamento, E2E, carga e exploratórios; **nuvem Fly.io com PostgreSQL em contêiner próprio**.

**Propostas confirmadas pelo usuário em 17/10/2026**
1. Monólito modular + front estático em monorepo pnpm/Turborepo.
2. PostgreSQL com tenant por coluna + **Row Level Security**.
3. Tenant como "conta contratante"; no MVP, um tenant por treinador.
4. RBAC com permissões em código, papéis no banco e quatro papéis de sistema (`PLATFORM_ADMIN`, `PLATFORM_SUPPORT`, `TENANT_OWNER`, `TRAINER`).
5. Senha do link como **PIN de 6 dígitos por cliente**, válido para todos os links dele, com bloqueio após 5 erros e sessão de 30 dias no aparelho.
6. MFA obrigatório para admins.
7. Anamnese com modelos versionados por tenant, envio único e expiração em 7 dias.
8. Três superfícies como ilhas React no Astro; TanStack Query ao lado do Zustand.
9. Treino da vez em rotação circular, com escolha manual.
10. OpenTelemetry + Collector, com Grafana Cloud como backend sugerido.
11. Modalidade como campo do cliente com histórico; execução marca quem registrou e se foi presencial ou sozinho; treinador registra sessões presenciais na área dele.
12. Ferramentas de teste: Vitest, Testcontainers, Cucumber.js, Playwright, k6, Schemathesis.
13. No Fly.io: região `gru`, PgBouncer na frente do banco, backup contínuo com WAL-G ou pgBackRest para object storage com cópia fora do Fly, réplica só quando houver clientes pagantes, front no Cloudflare Pages.
14. Manter PostgreSQL (com `JSONB` para dados flexíveis) em vez de NoSQL; Redis só como complemento (seção 8.2).
15. Flags de avaliação como tabela de direitos por cliente, extensível a novos direitos.
16. Avaliação de dobras: Jackson & Pollock 7 dobras + Siri, peso ideal com alvo de 15%/25%, como na planilha.
17. Cliente vê as próprias avaliações na página da ficha quando a flag está ligada.

**Pontos em aberto resolvidos em 17/10/2026**
18. Nome do produto: **PersonalLife**.
19. Modelo de negócio: assinatura mensal por treinador, plano grátis com limite de clientes e planos pagos por faixa (seção 1.3).
20. Biblioteca de exercícios: base `gugeldev/exercicios-bd-ptbr` (CC0, português), importada no banco (seção 8.3).
21. Lista padrão de desvios posturais como proposta (seção 8.5).
22. Anamnese: modelo único com seção extra para consultoria e híbrido (seção 8.4).
23. Perguntas da anamnese: PAR-Q+ como base, mais histórico de saúde, objetivos e rotina (seção 8.4).
24. Link fixo por cliente, que sempre abre a ficha ativa (RN18).

25. Limites de clientes ativos por plano: FREE 5, START 20, PRO 60, STUDIO sem limite (seção 1.3).

**Adiados para depois do MVP (não bloqueiam a implementação)**
- Domínio do PersonalLife (o documento usa `personallife.com.br` como exemplo).
- Preços de cada plano (seção 1.3).
- Mídia (imagens ou vídeos) dos exercícios: a base escolhida não traz imagens. Opções para depois do MVP: produzir mídia própria ou licenciar a de uma base comercial.
