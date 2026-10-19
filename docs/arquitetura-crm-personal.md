# PersonalLife: Arquitetura de Software

CRM para personal trainers · Versão 1.4 · 18/10/2026 · Status: arquitetura aprovada; patch 1 aprovada; patch 2 aprovada

Mudanças da 1.4 (patch 2, seção 16): planos de serviço do treinador para os clientes (seção 16.1); preços dos planos da plataforma editáveis pelo admin (seções 1.3 e 16.2); painel de jobs no console admin (seção 16.3); cadastro com confirmação por e-mail e envio de e-mails por SMTP (seção 16.4); `body_part` da RepDB guardado e `goals` descartado (seção 8.3); domínio definido: `personallife.com.br` (seção 14).

Mudanças da 1.3: biblioteca padrão de exercícios trocada pela RepDB, traduzida por nós para o português, com imagens em todos os exercícios (seção 8.3); item 29 resolvido.

Mudanças da 1.2: mídia padrão da plataforma vem da RepDB (edição gratuita), com a licença conferida e as condições de uso registradas (seção 15.2.1); worker não amplia imagens da RepDB; como juntar a RepDB com a nossa biblioteca fica em aberto (seção 14, item 29).

Mudanças da 1.1 (patch 1): mídia explicativa dos exercícios na página de treino do cliente (seção 15, RN36 a RN42): mídia própria do treinador e links do YouTube, mecanismo para mídia da biblioteca padrão, processamento em worker, bucket público com cache, exibição na página do cliente e uso offline. O campo `Exercise.mediaUrl` dá lugar à tabela `ExerciseMedia`.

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
- Planos com limites aprovados. Os preços mensais ficam na configuração da plataforma e só o admin os edita (RN43); os valores ainda serão definidos:

| Plano | Clientes ativos | Observação |
|---|---|---|
| `FREE` | até 5 | Para experimentar; todas as funções do MVP |
| `START` | até 20 | |
| `PRO` | até 60 | |
| `STUDIO` | sem limite, vários treinadores | Quando a interface de estúdio existir |

- RN36. Ao atingir o limite do plano, o treinador não consegue **ativar** novos clientes, mas nada é bloqueado para os clientes que já estão ativos; inativar um cliente libera a vaga.
- RN37. Os limites ficam em configuração da plataforma, editável pelo admin, e não no código, para ajustar sem deploy.
- RN43. Os preços mensais dos planos (em centavos, BRL) ficam na configuração da plataforma, junto dos limites. Só o admin da plataforma edita os preços; o treinador só os vê. Preço vazio = ainda não definido.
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
- Estratégias de cache: assets em **precache** (com aviso "nova versão disponível"); `GET` da ficha e exercícios em **stale-while-revalidate**; mídia dos exercícios em **cache-first** com limite de tamanho e pré-download (seção 15.5).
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
| `exercises` | Biblioteca padrão e exercícios do tenant, regras de mídia (RN36 a RN42) |
| `workout-sheets` | Fichas, treinos e exercícios; ativação com arquivamento, duplicação, histórico |
| `magic-links` | Geração, revogação, validação de token + PIN, sessão do link, API pública |
| `training-logs` | Execuções e séries; treino da vez; evolução |
| `admin` | Console da plataforma: tenants, suporte com auditoria |
| `audit` | Log de auditoria (acessos a dados sensíveis, ações de admin, mudanças de papel) |
| `media` | Upload via URL pré-assinada, buckets, fila pg-boss e worker de processamento (seção 15.3) |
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
GET    /v1/link/sheet                            ficha ativa, treinos, treino da vez, mídia (15.6)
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
- URL `https://app.personallife.com.br/l/<token>` (domínio definido em 18/10/2026), token aleatório de **pelo menos 128 bits** (32 bytes base64url, `crypto.randomBytes`). O banco guarda só o **hash SHA-256**.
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
  media            ExerciseMedia[]        // seção 15.3 (substitui mediaUrl)
  nameEn           String?                // nome original em inglês, usado na busca
  tips             String[]               // dicas de execução
  tags             String[]               // ex.: knee_safe, no_axial_load
  met              Decimal?
  isUnilateral     Boolean  @default(false)
  source           String?                // "repdb-free"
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

**Escolha (revista em 18/10/2026, versão 1.3)**: [RepDB/exercise-dataset](https://github.com/RepDB/exercise-dataset), edição gratuita, no lugar da `gugeldev/exercicios-bd-ptbr`. A troca foi feita porque a RepDB traz imagens com uso comercial liberado, e a base anterior não tinha mídia utilizável (seção 15.2). Licença e condições na seção 15.2.1.

| Critério | RepDB (escolhida) | exercicios-bd-ptbr (anterior) |
|---|---|---|
| Idioma | Inglês, alemão e espanhol; **tradução para português feita por nós** | Português |
| Volume | 643 exercícios | 800+ exercícios |
| Mídia | 1.138 ilustrações WebP 512 px (poses inicial e final), uso comercial com crédito | Nenhuma utilizável |
| Dados extras | Dicas de execução, objetivos, tags (ex.: `knee_safe`), MET, unilateral, peso do corpo | Básicos |
| Licença | RepDB Free Tier v1.0: uso dentro do app, crédito obrigatório, sem redistribuir como dataset | CC0 |
| Dependência | Nenhuma: dados e imagens ficam no nosso banco e bucket | Nenhuma |

Perda aceita: cerca de 230 exercícios a menos que a base anterior. Os que fizerem falta entram como exercícios próprios dos tenants ou cadastrados pelo admin na biblioteca padrão.

**Importação**
- Script de seed (`prisma/seeds/exercises-repdb.ts`) lê o `exercises.json` de um **commit fixado**, mapeia os campos para `Exercise` (`tenantId = null`, `source = "repdb-free"`, `sourceId` = id da RepDB) e faz *upsert* por `(source, sourceId)`, para reimportar versões novas sem duplicar. As imagens viram `ExerciseMedia` da plataforma no mesmo passo (seção 15.2.1).
- **Tradução para português**: nome, descrição, instruções e dicas, a partir do inglês, por tradução automática com revisão de um profissional de educação física no console admin. A tradução fica só no nosso banco; não pode ser publicada como dataset (termo 3 da licença). O nome em inglês fica guardado (`nameEn`) e entra na busca, porque muitos treinadores usam os nomes em inglês.
- Mapeamento de campos: `difficulty` → `level`, `force_type` → `force`, `mechanic`, `category`, `equipment` (ausente = peso do corpo), `body_part` → `bodyPart` (lista fixa `BodyPart`, também usada como filtro), `primary_muscles`/`secondary_muscles`, `tips`, `tags`, `met`, `is_unilateral`. `goals` e `variation_group` não são guardados (decisão de 18/10/2026, patch 2). Grupos musculares e equipamentos são normalizados para listas fixas em português (enums no `packages/contracts`), usadas nos filtros.
- Exercícios com imagem compartilhada (variações quase iguais) continuam como exercícios separados, cada um com sua `ExerciseMedia` apontando para o mesmo arquivo.
- O admin pode editar ou desativar exercícios da base padrão no console; cada tenant pode criar os seus.
- A página "Sobre" do app traz o crédito obrigatório **"Exercise data by RepDB (repdb.co)"**, com link.
- Como ainda não há código nem banco em produção, a troca não exige migração de dados.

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
| Object storage | Tigris (integrado ao Fly, compatível com S3) para mídia, fotos posturais e backups; ou outro S3 fora do Fly para os backups. A mídia dos exercícios fica num bucket público próprio, separado (seção 15.3) |
| Worker | *Process group* `worker` no app `crm-api`, mesma imagem com `ffmpeg`, consumindo a fila pg-boss (seção 15.3) |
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
| Patch 1 | Mídia explicativa dos exercícios na página do cliente (seção 15.8) |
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
20. Biblioteca de exercícios: base `gugeldev/exercicios-bd-ptbr` (CC0, português), importada no banco. **Substituída em 18/10/2026 pela RepDB** (item 29).
21. Lista padrão de desvios posturais como proposta (seção 8.5).
22. Anamnese: modelo único com seção extra para consultoria e híbrido (seção 8.4).
23. Perguntas da anamnese: PAR-Q+ como base, mais histórico de saúde, objetivos e rotina (seção 8.4).
24. Link fixo por cliente, que sempre abre a ficha ativa (RN18).

25. Limites de clientes ativos por plano: FREE 5, START 20, PRO 60, STUDIO sem limite (seção 1.3).

**Adiados para depois do MVP (não bloqueiam a implementação)**
- Valores dos preços de cada plano (seção 1.3). Desde a patch 2 o admin os edita no console (RN43).
- Provedor real de e-mail. Até lá, o Mailpit recebe os e-mails em produção (seção 16.4).

**Propostas da patch 1, confirmadas pelo usuário em 18/10/2026**
26. Mídia do treinador substitui a da plataforma para os clientes dele, sem misturar (RN38).
27. Limites por arquivo (imagem 10 MB, vídeo 60 MB e 60 s, sem som) e cota de armazenamento por plano: FREE 200 MB, START 2 GB, PRO 10 GB, STUDIO 50 GB (seção 15.3).
28. Links do YouTube aceitos, só para uso online (seção 15.5).

**Decidido em 18/10/2026**: mídia padrão da plataforma vem da RepDB, edição gratuita, com crédito "Exercise data by RepDB (repdb.co)" (seção 15.2.1). As imagens da free-exercise-db continuam fora.

29. Biblioteca padrão passa a ser **só a RepDB**, traduzida para o português, no lugar da base anterior (decidido em 18/10/2026; seção 8.3).

**Decidido em 18/10/2026 (patch 2, seção 16)**
30. Domínio do PersonalLife: `personallife.com.br`. Web e API em `app.personallife.com.br`; CDN de mídia em `media.personallife.com.br`.
31. Da RepDB, guardar `body_part`; não guardar `goals` (seção 8.3).
32. Cadastro de treinador sempre responde 202 e exige confirmação por e-mail; o dono de um e-mail já cadastrado recebe um aviso (achado S8 da revisão).
33. E-mails por SMTP. Mailpit em desenvolvimento, testes e produção, até existir um provedor real; depois, o Mailpit repassa ao provedor.
34. Preços dos planos da plataforma editáveis só pelo admin (RN43).
35. Planos de serviço do treinador, ligados a cada cliente, sem cobrança (seção 16.1).
36. Painel de jobs (pg-boss) no console admin, só para `PLATFORM_ADMIN` (seção 16.3).
37. Apps de preview sem mídia (`MEDIA_ENABLED=false`); varredura de mídia pendente a cada 15 minutos; busca de exercícios sem diferença de acentos.

## 15. Patch 1: mídia explicativa dos exercícios

Primeira mudança sobre a v1.0. Objetivo: na página do cliente (link fixo, seção 6.1), cada exercício do treino passa a mostrar **como se faz**, com imagem ou vídeo, além das instruções em texto que já vêm da biblioteca. Funciona offline na academia, como o resto da página.

### 15.1 Regras de negócio

- RN36. Um exercício pode ter **até 6 mídias**, em ordem: imagem (foto ou GIF), vídeo curto próprio ou link de vídeo do YouTube.
- RN37. A mídia tem dois donos possíveis:
  - **Plataforma**: mídia da biblioteca padrão, cadastrada pelo admin no console.
  - **Tenant**: mídia que o treinador envia para um exercício próprio **ou para um exercício da biblioteca padrão**. Só os clientes daquele tenant a veem.
- RN38. O cliente vê a mídia do tenant quando ela existe; senão, a da plataforma; senão, só as instruções em texto. Não há mistura das duas listas, para o treinador ter controle do que o cliente vê.
- RN39. Enviar, reordenar e remover mídia exige a permissão `exercise-media:write` (papéis `TENANT_OWNER` e `TRAINER`). Na biblioteca padrão, `platform:exercise-library:manage` (admin).
- RN40. Limites por arquivo: imagem até 10 MB; vídeo até 60 MB e 60 segundos. O vídeo é convertido para um formato que toca em qualquer celular (15.3); o som é removido por padrão, porque a mídia é para ver na academia.
- RN41. Fichas arquivadas continuam mostrando a mídia atual do exercício (a mídia não é congelada na ficha, diferente da prescrição). Mídia removida some das fichas na próxima sincronização.
- RN42. O treinador declara, no envio, que tem direito de usar a mídia (termo de uso). O cliente nunca envia mídia.

### 15.2 De onde vem a mídia

| Origem | Situação |
|---|---|
| Imagens da free-exercise-db (base anterior da biblioteca, substituída na versão 1.3) | **Não usar.** A tradução em português manteve só os caminhos das imagens e afirma que não tem permissão para redistribuí-las; a licença CC0/Unlicense cobre os dados em JSON, não as imagens. Sem origem confirmada, o risco num produto pago não compensa. |
| Mídia própria do treinador | **Disponível a partir da patch.** Resolve o problema já: cada treinador grava seus exercícios ou usa vídeos do próprio canal. |
| Links do YouTube | **Disponível a partir da patch**, só online (15.5). Muitos treinadores já têm canal. |
| Mídia padrão da plataforma | **RepDB, edição gratuita** (decidido em 18/10/2026; seção 15.2.1). Ilustrações de duas poses, uso comercial dentro do app com crédito obrigatório. Cada mídia da plataforma guarda origem, licença e crédito. |

### 15.2.1 Mídia padrão: RepDB (decidido em 18/10/2026)

Fonte escolhida pelo usuário: [RepDB/exercise-dataset](https://github.com/RepDB/exercise-dataset), edição gratuita, conferida em 18/10/2026 (commit `d86f961`, licença "RepDB Free Tier License v1.0", arquivo `LICENSE-DATA.md`).

**O que vem**: 643 exercícios, cada um com ilustrações WebP 512×512 em estilo chapado (495 com duas poses, `start` e `peak`; 148 alongamentos com uma pose, `main`), 1.138 imagens, cerca de 19 MB no total. Textos em inglês, alemão e espanhol; **não há português**. Não há vídeo nem animação na edição gratuita.

**Licença: o uso é permitido, com condições.** Diferente da free-exercise-db, aqui o próprio autor declara que as imagens são originais dele e libera o uso comercial.

| Termo da licença | O que significa para nós |
|---|---|
| 1. Uso gratuito, pessoal e comercial, **dentro de aplicativos** | Permitido exibir as imagens no PersonalLife, inclusive nos planos pagos |
| 2. **Atribuição obrigatória**: link visível "Exercise data by RepDB (repdb.co)" | Crédito na página "Sobre" do app e no painel "Como fazer" de cada exercício com mídia RepDB (campo `attribution`, seção 15.3) |
| 3. **Proibido redistribuir como dataset ou API** (inclusive versão modificada) | Servir as imagens aos nossos usuários pelo bucket público é uso dentro do app. Não podemos: oferecer exportação da biblioteca padrão, expor uma API pública de exercícios, nem permitir listagem do bucket. As rotas de exercícios já exigem login, e o link do cliente só expõe os exercícios da ficha dele |
| 4. Redimensionar, recortar e recolorir é permitido; versões ampliadas ou sem fundo seguem a regra 3 | O worker **não amplia** essas imagens: gera só a miniatura de 320 px e usa o original de 512 px como tela cheia (as outras mídias seguem a regra de 960 px) |
| 5. **Proibido usar as imagens em IA generativa** (restilizar, treinar, usar como referência) | Não podemos gerar a partir delas as imagens que faltam para os outros exercícios |
| 6. A pasta `premium-samples/` é só para avaliação | Fica fora da importação |
| 7. Sem garantia, não é orientação médica | Coberto pelo termo de uso do PersonalLife |

O licenciante fica na Alemanha (pessoa física, contato support@repdb.co) e a licença diz "todos os direitos reservados". Como os termos podem mudar, guardamos em cada mídia importada a origem, a versão da licença e o commit da importação, e uma cópia da licença vai junto no repositório (`prisma/seeds/licenses/repdb-free-v1.0.md`). A edição paga (Standard) tira a exigência de crédito e traz animações para 519 exercícios; fica como opção futura, sem mudar a arquitetura.

**Encaixe com a nossa biblioteca**: a RepDB passou a ser a própria biblioteca padrão (seção 8.3), então todos os 643 exercícios da plataforma têm imagem desde a importação.

**Importação das imagens** (parte do seed `prisma/seeds/exercises-repdb.ts`, rodado pelo admin, idempotente por `(source, sourceId)`):
1. Baixa o snapshot do commit fixado e confere a licença.
2. Para cada exercício, cria uma ou duas `ExerciseMedia` da plataforma (`kind = IMAGE`, legendas "Posição inicial" e "Posição final", ou sem legenda para `main`), com `source = "repdb-free"`, `license = "RepDB Free Tier v1.0"` e `attribution = "Exercise data by RepDB (repdb.co)"`.
3. Sobe as imagens ao bucket público pelo mesmo worker (só miniatura, sem ampliar).

### 15.3 Armazenamento e processamento

```mermaid
flowchart LR
  T[Treinador / Admin] -- 1. pede upload --> API
  API -- 2. URL pré-assinada --> T
  T -- 3. envia arquivo --> Raw[(Bucket privado: originais)]
  T -- 4. confirma --> API
  API -- 5. job --> Q[(pg-boss no PostgreSQL)]
  Q --> W[Worker: sharp + ffmpeg]
  W -- lê --> Raw
  W -- 6. grava versões --> Pub[(Bucket de mídia pública)]
  W -- 7. READY --> DB[(ExerciseMedia)]
  C[Página do cliente] -- GET --> CDN[CDN] --> Pub
```

- **Dois buckets no Tigris** (seção 12):
  - `media-raw`, privado: arquivo original enviado. Apagado 30 dias depois do processamento.
  - `media-public`, leitura pública, atrás do CDN: só as versões processadas. Fica **separado** do bucket privado de fotos posturais e backups, que continuam com URL assinada.
- **Por que público**: mídia de exercício não é dado pessoal do cliente, e URL estável é o que permite o cache offline (uma URL assinada muda a cada leitura e quebraria o cache). As chaves usam o hash do conteúdo (`ex/{sha256}/{variante}.webp`), não dá para listar o bucket nem adivinhar arquivos, e o arquivo nunca muda: cabeçalho `Cache-Control: public, max-age=31536000, immutable`.
- **Processamento** em um job do **pg-boss** (fila sobre o próprio PostgreSQL, sem Redis), executado por um *process group* `worker` no app `crm-api` do Fly (mesma imagem Docker, com `ffmpeg` instalado; comando `node dist/worker.js`):
  - Imagem: `sharp` remove metadados (EXIF com localização), gera WebP em 320 px (miniatura) e 960 px (tela cheia), nunca ampliando além do original (exigência da licença RepDB, seção 15.2.1). GIF animado vira vídeo MP4, que é bem menor.
  - Vídeo: `ffmpeg` gera MP4 H.264, 720p no máximo, ~1,5 Mbit/s, sem som, com `faststart`, mais um pôster WebP (primeiro quadro). Isso resolve o caso comum do iPhone enviar HEVC `.mov`, que não toca em vários Android.
  - YouTube: guarda só o id do vídeo; a miniatura vem do próprio YouTube.
- Estados: `PENDING` → `PROCESSING` → `READY` ou `FAILED` (com motivo mostrado ao treinador). O cliente só recebe mídia `READY`.
- Remoção: *soft delete*; os objetos públicos são apagados 30 dias depois, para aparelhos offline com a ficha antiga não ficarem com mídia quebrada no meio do treino.

**Modelo de dados** (substitui o campo `Exercise.mediaUrl` da seção 8):

```prisma
enum MediaKind   { IMAGE VIDEO YOUTUBE }
enum MediaStatus { PENDING PROCESSING READY FAILED }

model ExerciseMedia {                      // RN36-RN42
  id          String      @id @default(uuid())
  tenantId    String?                      // null = mídia da plataforma
  exerciseId  String
  exercise    Exercise    @relation(fields: [exerciseId], references: [id])
  kind        MediaKind
  status      MediaStatus @default(PENDING)
  position    Int                          // ordem de exibição
  rawKey      String?                      // original no bucket privado
  sha256      String?                      // base das chaves públicas
  variants    Json?                        // { thumb, full, video, poster } com largura, altura, bytes
  durationSec Int?
  youtubeId   String?
  caption     String?                      // ex.: "posição inicial"
  source      String?                      // só plataforma: origem
  license     String?                      // só plataforma: licença
  attribution String?                      // só plataforma: crédito exibido
  failReason  String?
  createdById String
  createdAt   DateTime    @default(now())
  deletedAt   DateTime?
  @@index([exerciseId, tenantId, position])
}
```

RLS como a de `Exercise`: o tenant lê `tenantId IS NULL OR tenantId = current_setting(...)` e só escreve nas próprias linhas. A mídia de um tenant ligada a um exercício da plataforma não fica visível a outros tenants.

**Limite de armazenamento por plano**: FREE 200 MB, START 2 GB, PRO 10 GB, STUDIO 50 GB, contando os arquivos processados. Ao atingir o limite, o envio é recusado com aviso; nada é apagado. Valores confirmados em 18/10/2026 (seção 14, item 27).

### 15.4 Como aparece na página de treino

- **Lista do treino**: cada exercício ganha uma miniatura quadrada à esquerda do nome (a primeira mídia; o pôster, se for vídeo, com um ícone de play). Sem mídia, aparece o ícone do grupo muscular, sem espaço vazio.
- **Toque na miniatura ou em "Como fazer"** abre uma folha (bottom sheet) com:
  1. A mídia em destaque: vídeo em loop, sem som, `playsinline` (toca dentro da página no iPhone); imagens em carrossel com deslize. Quando o exercício tem duas imagens com legenda de posição inicial e final, elas alternam a cada segundo, como um GIF.
  2. As instruções em passos (da biblioteca).
  3. A observação do treinador para aquele exercício na ficha (`WorkoutExercise.notes`), em destaque.
  4. Para mídia da plataforma, o crédito em letra pequena.
- A folha não interrompe a execução: o cronômetro de descanso continua visível e as séries podem ser marcadas com ela aberta.
- **Área do treinador**: na tela do exercício, uma seção "Mídia" com arrastar e soltar para enviar, reordenar e remover, colar link do YouTube e ver o estado do processamento. Para exercícios da biblioteca padrão, a seção mostra a mídia da plataforma e o botão "Usar minha mídia" (RN37/RN38). Na montagem da ficha, a miniatura aparece ao lado de cada exercício.
- Acessibilidade: `alt` com o nome do exercício e a legenda; o vídeo respeita `prefers-reduced-motion` (não toca sozinho, mostra o pôster com play).

### 15.5 Offline

Complementa a seção 6.3.

- `GET /v1/link/sheet` passa a trazer, em cada exercício, a lista de mídia já resolvida pela RN38, com URL de cada variante, dimensões e bytes. O payload segue pequeno (só metadados).
- **Pré-download**: ao abrir a página com internet, o app baixa em segundo plano a mídia da ficha ativa, começando pelo treino da vez:
  - Miniaturas e imagens de tela cheia: sempre.
  - Vídeos próprios: os do treino da vez, sempre; os dos outros treinos, só quando a conexão não é medida ou lenta (`navigator.connection`, onde existe; no iPhone, que não tem essa API, baixa todos se somarem menos de 50 MB).
  - Um aviso discreto mostra o progresso ("Mídia pronta para usar offline") e há um botão "Baixar tudo agora" para o cliente que vai treinar sem sinal.
- **Cache**: Cache API, em um cache próprio `exercise-media` no service worker (Workbox), estratégia *cache-first*, com `ExpirationPlugin` (limite de 300 MB e LRU) e `RangeRequestsPlugin`, sem o qual o Safari não toca vídeo vindo do cache. Ao trocar de ficha, a mídia que saiu da ficha ativa é removida do cache.
- O app chama `navigator.storage.persist()` depois da instalação na tela inicial (seção 6.4), para o navegador não apagar a mídia quando faltar espaço. Se o cache for apagado mesmo assim, a página continua funcionando: mostra a miniatura do grupo muscular e as instruções em texto.
- **YouTube** não funciona offline (os termos do YouTube não permitem guardar o vídeo). Offline, o cartão mostra a miniatura e o aviso "Precisa de internet para ver este vídeo". O player usa `youtube-nocookie.com`, e a CSP passa a permitir esse domínio em `frame-src`.
- O tamanho do cache e as falhas de download entram na telemetria do PWA (15.7), para ajustar os limites com dados reais.

### 15.6 API

```
# Área do treinador
POST   /v1/exercises/:id/media/uploads          exercise-media:write → URL pré-assinada + mediaId (PENDING)
POST   /v1/exercises/:id/media/:mediaId/complete exercise-media:write → enfileira o processamento
POST   /v1/exercises/:id/media/youtube          exercise-media:write { url } → READY na hora
GET    /v1/exercises/:id/media                  exercise:read        → do tenant e da plataforma, com estado
PUT    /v1/exercises/:id/media/order            exercise-media:write { ids[] }
DELETE /v1/exercises/:id/media/:mediaId         exercise-media:write
GET    /v1/tenant/storage                       tenant:read          → uso e limite do plano

# Console admin
POST   /v1/admin/exercise-library/:id/media/uploads   platform:exercise-library:manage
(mesmas rotas de complete, youtube, ordem e remoção sob /v1/admin/exercise-library/:id/media)

# Página do cliente
GET    /v1/link/sheet                           agora com media[] por exercício (RN38)
```

O módulo `media` (seção 7.1) passa a cuidar de URLs pré-assinadas, buckets, fila e worker; o módulo `exercises` cuida das regras RN36 a RN42. Mudança compatível no contrato: `media[]` é um campo novo, PWAs instalados antigos o ignoram.

### 15.7 Telemetria, segurança e testes

- **Telemetria**: spans do job (`media.process`, com `media.kind` e duração), métricas de envios, falhas por motivo, tempo até `READY`, bytes por tenant; no PWA, acerto de cache da mídia, bytes em cache e falhas de pré-download. Alerta se a fila tiver jobs parados há mais de 15 minutos.
- **Segurança**: tipo do arquivo conferido pelo conteúdo (não pela extensão) no worker; tamanho máximo imposto na URL pré-assinada; EXIF removido; processamento com timeout e limite de memória; o worker nunca expõe o bucket privado. Rate limit nas rotas de upload.
- **LGPD**: a mídia não contém dados do cliente. Um vídeo pode mostrar o treinador ou terceiros; o termo de uso atribui essa responsabilidade a quem envia (RN42).
- **Testes** (seção 11):
  - Unitário: regra de resolução RN38, limites RN36/RN40, cálculo de cota.
  - Integração: rotas com RLS entre tenants (mídia do tenant A ligada a exercício padrão não aparece para o B), Testcontainers com MinIO (compatível com S3) e o worker real com `ffmpeg` convertendo amostras HEVC, GIF e JPEG.
  - BDD: feature "Mídia do exercício", por exemplo: *Dado que o treinador enviou um vídeo para "Agachamento livre", quando o cliente abre o treino sem internet, então vê o vídeo do treinador.*
  - E2E (Playwright, inclusive WebKit): envio pelo treinador, exibição na página do cliente, `context.setOffline(true)` depois do pré-download, aviso do YouTube offline.
  - Carga (k6): `GET /v1/link/sheet` com mídia no pico da academia; a mídia em si sai do CDN e não pesa na API.
  - Exploratório: charter "academia com sinal ruim e celular com pouco espaço".

### 15.8 Entrega

| Passo | Conteúdo |
|---|---|
| 1 | Migration `ExerciseMedia` (expandir: o campo `mediaUrl` sai depois, em outra migration), buckets, process group `worker`, pg-boss |
| 2 | Envio e processamento na área do treinador, com cota |
| 3 | Exibição na página do cliente e no montador de ficha |
| 4 | Pré-download e cache offline, telemetria |
| 5 | Mídia na biblioteca padrão pelo console admin e importação da RepDB, com crédito na página "Sobre" (seção 15.2.1) |

Depende das fases 3 (fichas) e 4 (página do cliente) do roteiro.

## 16. Patch 2: planos de serviço, e-mail e operação

Segunda mudança sobre a v1.0 (versão 1.4 do documento, release `v0.3.0`). Escopo aprovado pelo usuário em 18/10/2026 (seção 14, itens 30 a 37).

### 16.1 Planos de serviço do treinador

O treinador cria os próprios planos (por exemplo, "Consultoria mensal", R$ 300,00) e liga um plano a cada cliente. Não confundir com os planos da plataforma (seção 1.3), que a plataforma cobra do treinador.

- RN44. Um plano tem nome (único no tenant), descrição opcional, preço em centavos (BRL, até R$ 100.000,00), período (`MONTHLY`, `QUARTERLY`, `SEMIANNUAL`, `YEARLY`) e situação (ativo ou inativo). O plano pertence ao tenant.
- RN45. Um cliente tem zero ou um plano atual. Trocar de plano encerra o atual na data de início do novo; o sistema guarda o histórico. A data de início é hoje ou uma data passada no fuso `America/Sao_Paulo` (não há plano agendado para o futuro) e não pode ser antes do início do plano atual. Dar de novo o mesmo plano, com o mesmo preço e período, não muda nada; com outra data de início, a API recusa (400). Cada período guarda uma cópia do preço e do período do plano no dia em que começou; mudar o preço do plano não muda os clientes que já o têm.
- RN46. Um plano que algum cliente usa ou usou não pode ser apagado, só desativado. Um plano inativo não pode ser dado a um cliente novo. A troca de plano trava a linha do plano (`FOR SHARE`), então uma desativação em paralelo não passa entre a verificação e a gravação.
- RN47. Na `v0.3.0` não há cobrança nem registro de pagamento, e a página do cliente não mostra o plano. As datas usam o fuso `America/Sao_Paulo`.

Modelo: `ServicePlan` e `ClientServicePlan` (tabelas de tenant com RLS estrita). Um índice único parcial garante um só plano atual por cliente. A exportação LGPD do cliente inclui o histórico de planos. Permissões: `service-plan:read` e `service-plan:write` (`TENANT_OWNER` e `TRAINER`); a regra de dono do cliente (`:own`) vale para o plano do cliente. Mudar o plano de um cliente também exige `client:write`.

### 16.2 Preços dos planos da plataforma

- `PlatformConfig.planPrices` guarda o preço mensal de cada plano (RN43). Uma linha antiga sem preços lê os valores padrão (`FREE` = 0; os outros vazios).
- O admin edita os preços na página de configuração do console (`platform:config:manage`). Um pedido sem `planPrices` mantém os preços guardados. Cada mudança grava uma linha de auditoria.
- O treinador vê os planos, limites e preços em `GET /v1/platform/plans`, só para leitura.

### 16.3 Painel de jobs no console admin

- Visão das filas: para cada fila (primária, de tenant, dead-letter e de evento), o número de jobs em cada estado, o cron e a última execução.
- Lista de jobs com filtros (fila, estado, tenant, datas) e detalhe de um job (payload, saída e erro).
- Ações: tentar de novo uma tarefa com falha, cancelar uma tarefa criada ou em nova tentativa, e rodar agora uma tarefa primária (com uma janela opcional). Uma tarefa ativa não pode ser cancelada: o pg-boss muda só a linha, e a tarefa continua (por exemplo, o e-mail sai). Uma tarefa cancelada não volta a rodar pelo painel; use "rodar agora" ou espere o próximo cron. Cada ação pede um motivo e grava uma linha de auditoria.
- Na interface, o painel se chama "Tarefas agendadas" (decisão de 18/10/2026).
- RN48. Só `PLATFORM_ADMIN` usa o painel (`platform:jobs:read`, `platform:jobs:manage`); a guarda da plataforma já exige MFA. Os payloads de job levam só ids. Mesmo assim, a API troca por `[REDACTED]` os valores de chaves com cara de segredo ou dado pessoal e corta payloads acima de 8 KB.

### 16.4 Cadastro com confirmação e envio de e-mails

- `POST /v1/auth/register` pede só nome, e-mail, nome do negócio (opcional) e a versão dos termos aceitos; a senha fica para a página de confirmação (decisão do HITL de 2026-10-18, onda C do patch 2). A rota sempre responde 202, depois do mesmo tempo mínimo (400 ms), para e-mail novo ou já cadastrado (achado S8), e não faz trabalho de argon2. Para um e-mail novo, a API guarda um cadastro pendente (`PendingRegistration`, 24 horas, sem senha) e envia o link de confirmação. Para um e-mail já cadastrado, envia um aviso com o link da página "Esqueci minha senha", sem token.
- Um segundo cadastro de um e-mail com cadastro pendente aberto não muda nome, nome do negócio nem versão dos termos, e não estende o prazo (LGPD). Ele só pede um novo envio do e-mail, que sai em uma nova janela de 15 minutos (achado P2-S1). Só um cadastro pendente vencido recebe os dados novos.
- A versão dos termos aceitos precisa ser a `termsVersion` atual de `PlatformConfig` (no máximo 32 caracteres); senão a resposta é 409 `TERMS_VERSION_MISMATCH` e o PWA pede para recarregar a página (achado P2-S6).
- O token de confirmação tem 32 bytes; o banco guarda só o SHA-256. Cada envio cria um token novo e mantém o hash do token anterior (`previousTokenHash`), então o link do e-mail anterior continua valendo (achado P2-A5). Uma falha de envio devolve o token anterior como atual.
- O link leva o token no fragmento (`/confirm-registration#token=...`, `/reset-password#token=...`), que o navegador não envia ao servidor (achado P2-S2). O PWA lê o fragmento e o tira da barra de endereço antes de qualquer requisição; o token fica no `sessionStorage` da aba até o fim da confirmação, para que um recarregamento funcione. O nginx serve as duas páginas com `Referrer-Policy: no-referrer`, `Cache-Control: no-store` e sem log de acesso. Um link antigo com `?token=` ainda funciona nesta versão.
- A página de confirmação não confirma nada ao abrir: ela chama `POST /v1/auth/register/preview`, que devolve só o e-mail do token, sem abrir sessão e sem mudar nada (achado P2-S4). Depois mostra o e-mail, o campo de senha (regras da senha, mostrar/ocultar, campo `username` oculto para o gerenciador de senhas) e o botão.
- `POST /v1/auth/register/confirm` recebe o token e a senha (regra `Password`, 10 a 128). Uma única transação consome o cadastro pendente e cria o usuário, o tenant, os vínculos, a chave de dados e o registro de auditoria com a versão dos termos (consentimento do RN04); uma falha não deixa usuário sem tenant e o link continua valendo. Um token usado, vencido ou desconhecido dá 404 `REGISTRATION_TOKEN_INVALID`. Um job diário apaga os cadastros pendentes vencidos.
- Troca de senha: o token de troca vale uma vez também com pedidos simultâneos (consumo atômico). Um token novo invalida os anteriores do usuário, e uma senha nova apaga os tokens abertos.
- Os e-mails de troca de senha, confirmação e aviso saem pelo job `auth.mail` (pg-boss, no processo da API), com no máximo um e-mail de cada tipo por pessoa a cada 15 minutos. O payload leva só ids; o job lê o endereço no banco e cria o token.
- Limites (achado P2-S3): no máximo `AUTH_MAIL_IP_DAILY_LIMIT` (padrão 20) pedidos de cadastro e de troca de senha por IP por dia, e `AUTH_MAIL_GLOBAL_HOURLY_LIMIT` (padrão 200) e-mails de autenticação por hora na plataforma. Acima do limite a rota responde 202, nada é enviado, e a API registra log com `alert=auth.mail_limit` e a métrica `personallife.auth.mail_limited`, que dispara o alerta. Os contadores ficam na memória de cada máquina da API (hoje uma máquina). O nginx usa o `Fly-Client-IP` como endereço do cliente.
- Transporte SMTP (`MAIL_TRANSPORT=smtp`, `MAIL_SMTP_URL` como segredo, com usuário e senha). Desenvolvimento, testes e produção usam o Mailpit. Em produção, o Mailpit é um app privado no Fly.io (rede interna, volume, senha na interface e autenticação SMTP obrigatórias, mensagens guardadas por 1 dia). Até existir um provedor real, o operador abre o Mailpit e envia o link ao treinador. Com um provedor, o Mailpit passa a repassar os e-mails (`MP_SMTP_RELAY_*`), sem mudar o código. Nos apps de preview não há Mailpit: a API grava os links no log (`MAIL_LOG_LINKS=true`, recusado fora de `deployment.environment=preview`).
- Os modelos de e-mail usam `<table>`, CSS inline, as cores HSL do PWA (com `bgcolor` hexadecimal no botão, para o Outlook) e textos em pt-BR. Eles mostram o prazo real do link (24 horas na confirmação, o prazo configurado na troca de senha) e não levam dados do usuário.

### 16.5 Operação

- Apps de preview rodam com `MEDIA_ENABLED=false`: as rotas de mídia respondem 503 `MEDIA_DISABLED` e a API não exige S3 nem o worker.
- A varredura de mídia pendente (`media.sweep-pending`) roda a cada 15 minutos, com janelas de 15 minutos.
- A busca de exercícios ignora acentos (extensão `unaccent` do PostgreSQL), no nome em português e no nome em inglês.

### 16.6 API

| Rota | Permissão |
|---|---|
| `POST /v1/auth/register` (202), `POST /v1/auth/register/preview`, `POST /v1/auth/register/confirm` | `@Public()` |
| `GET /v1/platform/plans` | `tenant:read` |
| `GET`, `POST /v1/service-plans`; `GET`, `PATCH`, `DELETE /v1/service-plans/:id` | `service-plan:read` / `service-plan:write` |
| `GET`, `PUT`, `DELETE /v1/clients/:id/service-plan` | `service-plan:read` / `service-plan:write` e regra de dono |
| `GET /v1/admin/jobs/overview`, `GET /v1/admin/jobs`, `GET /v1/admin/jobs/:queue/:id` | `platform:jobs:read` |
| `POST /v1/admin/jobs/run`, `POST /v1/admin/jobs/:queue/:id/retry`, `POST /v1/admin/jobs/:queue/:id/cancel` | `platform:jobs:manage` |
| `PUT /v1/admin/config` (com `planPrices`) | `platform:config:manage` |

### 16.7 Entrega

Na mesma `v0.3.0` entram também: a remoção de lógica copiada e de funções longas (achados A10, A14, R-A12 e R-A13), a sessão de treino por link no aparelho compartilhado, o hash do script de tema na CSP e a correção do teste instável do montador de ficha. A remoção de `Exercise.mediaUrl` (seção 15.8) fica para uma versão seguinte, quando nenhum PWA antigo usar o campo.
