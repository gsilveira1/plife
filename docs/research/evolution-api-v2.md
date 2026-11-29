# Evolution API v2 para multi-instância (1 instância por tenant + 1 da plataforma)

> Pesquisa para a issue #3. Data: 2026-11-29.
> Versão analisada: **v2.3.7** (marcada como *Latest* na página de releases; existem `2.4.0-rc1`/`rc2` como pre-release e uma tag `2.3.8` sem release publicada). É a mesma versão fixada no projeto irmão.
> Fontes principais: código-fonte na tag `2.3.7` do repositório oficial (hoje redirecionado de `EvolutionAPI/evolution-api` para `evolution-foundation/evolution-api`) e a documentação oficial em `doc.evolution-api.com`. Quando a doc e o código divergem, vale o código.

Abreviação usada nos links: `SRC` = `https://github.com/EvolutionAPI/evolution-api/blob/2.3.7`.

## Resumo executivo

1. **Multi-instância é nativa**: um único servidor Evolution hospeda N instâncias, cada uma com nome único e **token próprio** (`apikey` por instância). A chave global (`AUTHENTICATION_API_KEY`) é a única que pode criar/listar todas as instâncias — ela deve ficar só no backend da plataforma.
2. **Conexão**: QR code ou **pairing code** (código de 8 caracteres) via `GET /instance/connect/{instance}?number=55...`. Estado em `GET /instance/connectionState/{instance}` e via evento `CONNECTION_UPDATE`. Reconexão é automática, exceto em logout/ban (códigos 401/403/402/406).
3. **Webhooks**: por instância (`POST /webhook/set/{instance}`) ou global (env). Não há assinatura HMAC; a autenticação possível é por **headers customizados** ou por **JWT HS256** gerado pela própria Evolution (`jwt_key` no header). Há retry com backoff exponencial.
4. **Envio**: texto, mídia, áudio, enquete, lista, botões, etc. O retorno é a mensagem Baileys serializada; o id é `key.id` e o status inicial é `PENDING`. Recibos chegam via `MESSAGES_UPDATE` (`SERVER_ACK` → `DELIVERY_ACK` → `READ`).
5. **Botões e listas não são confiáveis** no canal Baileys (WhatsApp Web não oficial). O mantenedor do Baileys declarou o recurso descontinuado. Para menus, usar **texto numerado** ou **enquete (`sendPoll`)**.
6. **Risco de ban é inerente**: o canal Baileys é um cliente não oficial, e as diretrizes do WhatsApp proíbem explicitamente "unofficial clients, bulk messaging, auto-messaging". A Evolution **não documenta** limites de envio nem um processo de aquecimento (*warm-up*). A única ferramenta nativa de cadência é `delay` (simula "digitando…").
7. **Hospedagem**: Postgres (ou MySQL) é necessário na prática; Redis é opcional mas recomendado. A sessão (credenciais Signal) fica no Redis ou no Postgres. Por padrão ela **grava conteúdo de todas as mensagens, contatos e chats** no banco, o que importa para a LGPD. A telemetria vem ligada por padrão.
8. **Integrações nativas**: Typebot, OpenAI (inclusive transcrição de áudio), Dify, n8n, Flowise, EvoAI, "Evolution Bot" (webhook genérico) e **Chatwoot** (atendimento humano). Todas são configuradas por instância.

---

## 1. Ciclo de vida da instância

| Operação | Endpoint | Observações |
|---|---|---|
| Criar | `POST /instance/create` | Body: `instanceName`, `integration` (`WHATSAPP-BAILEYS` \| `WHATSAPP-BUSINESS` \| `EVOLUTION`), `qrcode`, `number`, `token` (se omitido, é gerado um UUID), além de `webhook`, settings (`rejectCall`, `groupsIgnore`, `alwaysOnline`, `readMessages`, `syncFullHistory`…), proxy e Chatwoot inline. [SRC/src/api/dto/instance.dto.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/dto/instance.dto.ts), [SRC/src/api/controllers/instance.controller.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/controllers/instance.controller.ts) |
| Conectar / obter QR | `GET /instance/connect/{instance}` | Se o estado é `close`, inicia a conexão e devolve `{ pairingCode, code, base64, count }`. Se é `connecting`, devolve o QR atual. Se é `open`, devolve o estado. [instance.controller.ts#L309](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/controllers/instance.controller.ts#L309) |
| Pairing code | `GET /instance/connect/{instance}?number=5511...` | Com `number`, o Baileys chama `requestPairingCode(number)`. O usuário digita o código de 8 caracteres em *Aparelhos conectados → Conectar com número*. [doc: instance-connect](https://doc.evolution-api.com/v2/api-reference/instance-controller/instance-connect), [whatsapp.baileys.service.ts#L374-L379](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L374-L379) |
| Ler estado | `GET /instance/connectionState/{instance}` | Retorna `state`: `open` \| `connecting` \| `close`. O banco guarda também `disconnectionReasonCode`, `disconnectionAt` e `disconnectionObject` (modelo `Instance`). |
| Listar | `GET /instance/fetchInstances` | Com a chave global, lista todas as instâncias. Com o token de uma instância, só aquela. |
| Reiniciar | `POST /instance/restart/{instance}` | |
| Logout | `DELETE /instance/logout/{instance}` | Desvincula o aparelho e mantém a instância. Na 2.3.7 foi corrigido o bug em que chaves antigas no Redis impediam o envio após reconectar (CHANGELOG 2.3.7). |
| Excluir | `DELETE /instance/delete/{instance}` | Faz logout e remove a instância. Por cascata, apaga mensagens, contatos e chats dela no Postgres (`onDelete: Cascade` no schema). |

**Detalhes importantes para o SaaS**

- **QR expira**: após `QRCODE_LIMIT` (padrão 30) QRs gerados sem leitura, a instância emite `no.connection` e fecha. É preciso chamar `connect` de novo. [whatsapp.baileys.service.ts#L336](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L336), [env.example](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/env.example)
- **Reconexão automática**: em `connection === 'close'`, reconecta sozinha, **exceto** quando o código é `loggedOut` (401), `forbidden` (403), 402 ou 406. Nesses casos grava `connectionStatus: close` e emite `STATUS_INSTANCE` e `CONNECTION_UPDATE`. Um 403 costuma indicar conta banida ou restringida. [whatsapp.baileys.service.ts#L426-L470](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L426)
- **`DEL_INSTANCE`** (minutos, ou `false`): remove automaticamente instâncias que não chegaram a `open` nesse prazo. Para SaaS, mantenha `false` e gerencie o ciclo de vida pela plataforma. [monitor.service.ts#L45](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/services/monitor.service.ts#L45)
- **Autenticação da API**: header `apikey`. A chave global libera tudo; o token da instância libera só as rotas `/{instanceName}` dela. [auth.guard.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/guards/auth.guard.ts). Isso permite guardar por tenant apenas o token da instância dele. Ainda assim, **o backend da plataforma deve ser o único cliente** da Evolution; não exponha a Evolution ao frontend.
- O projeto irmão já usa `create`, `connect`, `connectionState`, `logout` e `sendText` (`app-personal-manager-api/src/modules/messaging/whatsapp.service.ts`), sempre com a chave global.

## 2. Webhooks e eventos

**Configuração**

- **Por instância**: `POST /webhook/set/{instance}` com `{ webhook: { enabled, url, events[], headers, byEvents, base64 } }`, ou inline no `create`. Para consultar, `GET /webhook/find/{instance}`. [webhook.router.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/event/webhook/webhook.router.ts), [event.dto.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/event/event.dto.ts), [doc: webhooks](https://doc.evolution-api.com/v2/en/configuration/webhooks)
- **Global**: `WEBHOOK_GLOBAL_ENABLED`, `WEBHOOK_GLOBAL_URL`, `WEBHOOK_GLOBAL_WEBHOOK_BY_EVENTS` e um `WEBHOOK_EVENTS_<EVENTO>=true` por evento. Ele recebe eventos de **todas** as instâncias, e o payload traz `instance` (o nome). [env.example](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/env.example)
- `byEvents: true` acrescenta o evento ao final da URL (ex.: `.../messages-upsert`).
- **Recomendação**: um webhook global apontando para a plataforma, que roteia por `instance` para o tenant, é mais simples que configurar um webhook por instância. Por outro lado, o webhook por instância permite headers/segredo diferentes por tenant. As duas formas coexistem.

**Eventos relevantes** (lista completa em `env.example`)

| Evento | Uso |
|---|---|
| `QRCODE_UPDATED` | Novo QR/pairing code (`qrcode.base64`, `qrcode.pairingCode`) |
| `CONNECTION_UPDATE` | `state` (`open`/`connecting`/`close`) + `statusReason` |
| `MESSAGES_UPSERT` | Mensagem recebida, e também as enviadas pelo próprio aparelho |
| `MESSAGES_UPDATE` | Recibos: `status` = `SERVER_ACK` \| `DELIVERY_ACK` \| `READ` \| `PLAYED` \| `DELETED`, com `keyId` do envio. Também traz votos de enquete. [whatsapp.baileys.service.ts#L1600-L1702](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L1600), [renderStatus.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/utils/renderStatus.ts) |
| `SEND_MESSAGE` / `SEND_MESSAGE_UPDATE` | Mensagem enviada pela API / editada |
| `MESSAGES_SET`, `CHATS_*`, `CONTACTS_*` | Sincronização de histórico. Desligue se não precisar (volume alto e dados pessoais). |
| `CALL`, `PRESENCE_UPDATE`, `GROUPS_*`, `LABELS_*` | Opcionais |

**Payload** (todo evento): `{ event, instance, data, destination, date_time, sender, server_url, apikey }`. O campo `apikey` só traz o token da instância se `AUTHENTICATION_EXPOSE_IN_FETCH_INSTANCES=true`; caso contrário vem `null`. [webhook.controller.ts#L93-L103](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/event/webhook/webhook.controller.ts#L93), [channel.service.ts#L447-L459](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/services/channel.service.ts#L447)

**Autenticação do webhook** (a doc oficial não trata do assunto; o comportamento abaixo vem do código)

- **Não existe assinatura HMAC do corpo.**
- `headers` do webhook da instância são enviados como estão, o que permite um segredo compartilhado em header (`x-webhook-secret`).
- Se `headers` contiver `jwt_key`, a Evolution remove essa chave e envia `Authorization: Bearer <JWT HS256>` assinado com ela, payload `{ iat, exp: +10min, app: 'evolution', action: 'webhook' }`. O receptor valida com o mesmo segredo. O JWT não cobre o corpo. [webhook.controller.ts#L78-L86, L287-L300](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/event/webhook/webhook.controller.ts#L78)
- O webhook **global** só manda headers fixos. Para autenticá-lo, use um segredo na URL ou deixe a rede privada (Evolution e API na mesma rede interna).
- **Retry**: `WEBHOOK_RETRY_MAX_ATTEMPTS=10` com backoff exponencial e jitter; não há retry para 400/401/403/404/422. O receptor deve ser **idempotente** (chave: `data.key.id` + `event`).

**Outros transportes**: WebSocket, RabbitMQ, SQS, NATS, Pusher e Kafka, cada um com modo global e por instância. RabbitMQ/SQS evitam perder eventos se a API ficar fora do ar. [src/api/integrations/event](https://github.com/EvolutionAPI/evolution-api/tree/2.3.7/src/api/integrations/event)

## 3. Envio

Rotas em `POST /message/<tipo>/{instance}`: `sendText`, `sendMedia` (image/video/document por URL ou base64), `sendWhatsAppAudio` (PTT), `sendPtv`, `sendSticker`, `sendLocation`, `sendContact`, `sendReaction`, `sendPoll`, `sendList`, `sendButtons`, `sendStatus` e `sendTemplate` (só Cloud API). [sendMessage.router.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/routes/sendMessage.router.ts)

Opções comuns ([sendMessage.dto.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/dto/sendMessage.dto.ts)): `delay` (ms; manda presença "digitando…" pelo tempo indicado antes de enviar, em blocos de 20 s), `quoted`, `linkPreview`, `mentioned`, `webhookUrl`.

**Retorno**: o objeto da mensagem preparado por `prepareMessage`: `{ key: { id, remoteJid, fromMe }, pushName, status, message, messageType, messageTimestamp, instanceId, source }`. O **id** que deve ser guardado para correlacionar recibos é `key.id`. O `status` inicial costuma ser `PENDING`, e a evolução chega via `MESSAGES_UPDATE`. [whatsapp.baileys.service.ts#L4652](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L4652). Número sem WhatsApp → HTTP 400 com `response.message[].exists === false`, já tratado no projeto irmão.

**Botões e listas: não confiar.**
- A Evolution ainda expõe `sendButtons` (até 3 botões `reply`, ou `url`/`call`/`copy`/`pix` via `interactiveMessage.nativeFlowMessage`) e `sendList` (`listMessage`). [whatsapp.baileys.service.ts#L3313, #L3436](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L3313)
- O mantenedor do Baileys/WWebJS documenta que o WhatsApp bloqueou repetidas vezes os botões e listas enviados por clientes não oficiais, e que as bibliotecas decidiram "deprecate and remove this feature entirely". [Rajeh Taher, "Buttons and lists get deprecated by many libraries" (2023, editado em 2025)](https://dev.to/purpshell/buttons-and-lists-get-deprecated-by-many-libraries-54h)
- Na prática, a renderização varia por cliente (Android/iOS/Web/Desktop) e pode quebrar a qualquer atualização do WhatsApp. Botões e listas confiáveis só existem na **Cloud API oficial** (`integration: WHATSAPP-BUSINESS`), que exige templates aprovados para iniciar conversa fora da janela de 24 h.
- **Recomendação**: menus como **texto numerado** ("Responda 1, 2 ou 3"), com fallback de parsing tolerante. `sendPoll` é uma alternativa nativa que funciona em todos os clientes, mas o voto chega como `pollUpdates` em `MESSAGES_UPDATE` e precisa ser decifrado (a Evolution já faz isso).

## 4. Limites e risco de banimento

- **Não há limite de taxa documentado** pela Evolution nem pelo WhatsApp para o canal Baileys, e a Evolution não publica boas práticas de aquecimento. Os números de "X mensagens por dia" que circulam são folclore de comunidade, sem fonte primária.
- O que é primário:
  - As **Messaging Guidelines** do WhatsApp proíbem "use unofficial clients, bulk messaging, auto-messaging, auto-dialing, or automation to harm WhatsApp or our users" e "repeated unwanted contact". As consequências vão de aviso a "temporarily or permanently suspending an account". [whatsapp.com/legal/messaging-guidelines](https://www.whatsapp.com/legal/messaging-guidelines?lang=en)
  - O README do Baileys: "We discourage any stalkerware, bulk or automated messaging usage". [WhiskeySockets/Baileys](https://github.com/WhiskeySockets/Baileys)
- Implicações para o SaaS:
  - Cada tenant conecta **o próprio número**, e o risco de ban é dele. Isso precisa constar nos termos de uso e no onboarding.
  - A instância **compartilhada da plataforma** é o maior risco, porque concentra o volume de todos os tenants. Para ela, considerar fortemente a **Cloud API oficial** (a Evolution suporta `WHATSAPP-BUSINESS` com a mesma API REST), ou um número dedicado com volume baixo e apenas mensagens transacionais esperadas pelo destinatário.
  - Mitigações (bom senso, sem fonte oficial com números): mensagens só para quem tem relação prévia e espera a mensagem (lembretes de aula/pagamento); fila com cadência por instância e jitter (o projeto irmão já usa fila BullMQ); `delay`/presença; evitar links encurtados e conteúdo idêntico em massa; oferecer opt-out ("responda SAIR"); interromper o envio ao detectar `CONNECTION_UPDATE` com `statusReason` 401/403.

## 5. Recebimento (respostas, inclusive a menus)

- Toda mensagem recebida chega em `MESSAGES_UPSERT` com `data.key.remoteJid` (JID do contato), `data.key.fromMe=false`, `data.pushName`, `data.messageType` e `data.message`. [whatsapp.baileys.service.ts#L1332, #L1483](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L1483)
- Texto: `message.conversation` (a Evolution normaliza `extendedTextMessage` para `conversation`).
- Resposta citando uma mensagem nossa: `contextInfo.stanzaId` = `key.id` da mensagem original. Isso permite correlacionar a resposta com o lembrete enviado.
- Respostas a menus interativos (quando renderizam): `listResponseMessage.singleSelectReply.selectedRowId`, `buttonsResponseMessage.selectedButtonId` ou `templateButtonReplyMessage.selectedId`. A Evolution extrai esses campos em [getConversationMessage.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/utils/getConversationMessage.ts).
- Enquete: votos em `MESSAGES_UPDATE` (`pollUpdates`).
- Mídia: com `webhook.base64=true` vem embutida; caso contrário, pode ir para S3/MinIO (`S3_ENABLED`) ou ser baixada via endpoint `chat/getBase64FromMediaMessage`.
- Atenção a JIDs `@lid` (identificadores anônimos que o WhatsApp vem introduzindo): o número nem sempre vem em `remoteJid`. Normalize do lado da plataforma.

## 6. Hospedagem, sessão e dados (LGPD)

**Requisitos**
- **Banco**: Postgres (ou MySQL; há schema para os dois e uma variante para pgBouncer) via Prisma. Na prática é obrigatório, porque o modelo `Instance` e as rotas de autenticação por token dependem dele. [prisma/](https://github.com/EvolutionAPI/evolution-api/tree/2.3.7/prisma), [auth.guard.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/guards/auth.guard.ts)
- **Redis**: opcional, mas recomendado (cache e, se `CACHE_REDIS_SAVE_INSTANCES=true`, sessão). O `docker-compose.yaml` oficial sobe `api` + `redis` + `postgres:15` + `evolution-manager`. [docker-compose.yaml](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/docker-compose.yaml), [doc: instalação Docker](https://doc.evolution-api.com/v2/pt/install/docker)
- Pode usar o **mesmo Postgres** da plataforma em outro database/schema, mas um banco separado isola melhor (a Evolution roda as próprias migrations).
- Imagem Docker atual: `evoapicloud/evolution-api` (a antiga `atendai/...` parou na 2.2.x). Fixe a tag `v2.3.7`, nunca `latest`.
- Cada instância Baileys mantém um WebSocket permanente. O consumo de memória cresce com o número de instâncias e com a sincronização de histórico, então desligue `syncFullHistory`.

**Sessão (credenciais)**: definida em `defineAuthState()`. Ordem de uso: provedor externo de arquivos (`PROVIDER_ENABLED`), depois Redis (`CACHE_REDIS_SAVE_INSTANCES=true`), depois Postgres (tabela `Session`, quando `DATABASE_SAVE_DATA_INSTANCE=true`). [whatsapp.baileys.service.ts#L555-L573](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L555). Quem tem essas credenciais controla o WhatsApp do tenant; trate-as como segredo (backup cifrado, acesso restrito).

**Dados armazenados (relevante para LGPD)**: com os padrões do `env.example`, tudo fica ligado (`DATABASE_SAVE_DATA_NEW_MESSAGE`, `_MESSAGE_UPDATE`, `_CONTACTS`, `_CHATS`, `_HISTORIC`, `_LABELS`, `_IS_ON_WHATSAPP`):
- `Message`: `key` (JID/telefone), `pushName`, **conteúdo completo** em `message` (JSONB), `contextInfo`, timestamp.
- `MessageUpdate`: recibos de entrega/leitura.
- `Contact`: JID, `pushName`, foto de perfil. `Chat`: JID, nome, não lidas.
- `IsOnWhatsapp`: cache de números consultados.
- Mídia, se S3 estiver ligado.
[postgresql-schema.prisma](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/prisma/postgresql-schema.prisma)

A Evolution vira assim uma **segunda base de dados pessoais** (e conversas de terceiros, pois o histórico do aparelho do tenant é sincronizado). Recomendações:
- Desligar o que não for usado: `DATABASE_SAVE_DATA_HISTORIC=false`, `DATABASE_SAVE_DATA_CHATS=false`, `DATABASE_SAVE_DATA_CONTACTS=false`, `syncFullHistory=false`, eventos `*_SET` desligados. Avaliar `DATABASE_SAVE_DATA_NEW_MESSAGE=false` se a plataforma já persiste o que precisa a partir do webhook. Nesse caso, porém, os votos de enquete e algumas integrações, como o Chatwoot, dependem da mensagem salva; testar antes.
- Não há retenção automática. Purga só via `DELETE /instance/delete` (cascata) ou job próprio no banco.
- **Telemetria ligada por padrão** (`TELEMETRY_ENABLED` vazio = true): envia `{ route, apiVersion, timestamp }` para `log.evolution-api.com`. A rota inclui o **nome da instância**. Defina `TELEMETRY_ENABLED=false` e use nomes de instância opacos (ex.: UUID, não o nome do tenant). [sendTelemetry.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/utils/sendTelemetry.ts), [env.config.ts#L880](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/config/env.config.ts#L880)
- `SERVER_DISABLE_MANAGER=true` e `SERVER_DISABLE_DOCS=true` em produção reduzem a superfície exposta.

## 7. Integrações nativas (bot e atendimento humano)

Todas são habilitadas por flag de ambiente (`TYPEBOT_ENABLED`, `OPENAI_ENABLED`, `CHATWOOT_ENABLED`, `DIFY_ENABLED`, `N8N_ENABLED`, `FLOWISE_ENABLED`, `EVOAI_ENABLED`) e configuradas **por instância**. [src/api/integrations/chatbot](https://github.com/EvolutionAPI/evolution-api/tree/2.3.7/src/api/integrations/chatbot)

- **Typebot**: `POST /typebot/create/{instance}`, gatilho `all`/`keyword`/`none` (operadores contains/equals/regex…), `keywordFinish`, `expire` (min), `debounceTime`, `stopBotFromMe` (o bot para quando um humano responde do aparelho) e `keepOpen`. Sessão por contato (`open`/`paused`/`closed`) via `/typebot/changeStatus`. [doc: Typebot](https://doc.evolution-api.com/v2/en/integrations/typebot)
- **OpenAI**: `botType` `assistant` (Assistants API, `assistantId`) ou `chatCompletion`, com `speechToText` para transcrever áudios recebidos. Mesmos gatilhos e sessões. [openai.dto.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/chatbot/openai/dto/openai.dto.ts)
- **Evolution Bot / n8n / Dify / Flowise**: encaminham a mensagem para um endpoint externo e enviam a resposta. O Evolution Bot é um "webhook-bot" genérico, que permite implementar o bot dentro da própria plataforma com o mesmo controle de sessão.
- **Chatwoot**: espelha cada instância como inbox no Chatwoot (`chatwootUrl`, `chatwootAccountId`, `chatwootToken` no create ou `/chatwoot/set`), com importação de contatos/mensagens e reabertura de conversas. É o caminho pronto para **atendimento humano**, mas exige hospedar o Chatwoot (outro Postgres/Redis e mais dados pessoais).
- **Handoff bot → humano**: `stopBotFromMe` + `changeStatus` (`paused`) cobrem o caso "o personal responde e o bot se cala".

## 8. Recomendações para o plife

1. Uma instância Evolution (servidor) para todos. Nome de instância = UUID opaco por tenant, mais uma instância `platform`. Guardar o token por instância e usar a chave global só no serviço de provisionamento.
2. Instância da plataforma: avaliar Cloud API oficial (`WHATSAPP-BUSINESS`) para reduzir o risco de ban do número central. Tenants: Baileys com pairing code (melhor UX no celular que QR).
3. Webhook global interno (rede privada) com header secreto ou `jwt_key`, receptor idempotente e eventos mínimos: `CONNECTION_UPDATE`, `QRCODE_UPDATED`, `MESSAGES_UPSERT`, `MESSAGES_UPDATE`.
4. Menus em texto numerado. Não usar `sendButtons`/`sendList` no Baileys.
5. Fila com cadência por instância. Bloquear envios quando `state != open`. Alertar o tenant em 401/403.
6. Hardening: `TELEMETRY_ENABLED=false`, desligar persistência de histórico/chats/contatos, manager/docs desligados, imagem com tag fixa.

## Fontes

- Release/tag analisada: https://github.com/EvolutionAPI/evolution-api/releases (v2.3.7 = Latest; 2.4.0-rc1/rc2 pre-release)
- CHANGELOG 2.3.7: https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/CHANGELOG.md
- Código-fonte 2.3.7: https://github.com/EvolutionAPI/evolution-api/tree/2.3.7 (arquivos citados inline)
- `env.example`: https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/env.example
- Doc oficial: connect: https://doc.evolution-api.com/v2/api-reference/instance-controller/instance-connect
- Doc oficial: webhooks: https://doc.evolution-api.com/v2/en/configuration/webhooks
- Doc oficial: Typebot: https://doc.evolution-api.com/v2/en/integrations/typebot
- Doc oficial: instalação Docker: https://doc.evolution-api.com/v2/pt/install/docker
- WhatsApp Messaging Guidelines: https://www.whatsapp.com/legal/messaging-guidelines?lang=en
- Baileys README (disclaimer): https://github.com/WhiskeySockets/Baileys
- Mantenedor do Baileys sobre botões/listas: https://dev.to/purpshell/buttons-and-lists-get-deprecated-by-many-libraries-54h

## Lacunas / não verificado

- Nenhuma fonte primária dá números de limite de envio ou de *warm-up*. Qualquer valor precisa ser calibrado empiricamente.
- A renderização atual de `sendButtons`/`sendList` por cliente não foi testada aqui. A conclusão "não confiar" se apoia no histórico documentado pelo mantenedor do Baileys.
- A 2.4.0 ainda é release candidate e não foi analisada.
