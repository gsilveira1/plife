# Evolution API v2: sinais de conexão para número caído

> Pesquisa para a issue #19. Data: 2026-12-05.
> Versão analisada: **v2.3.7** (a mesma da pesquisa anterior, [#3](https://github.com/gsilveira1/plife/issues/3) / `docs/research/evolution-api-v2.md` na branch `research/evolution-api-v2`), que usa **Baileys `7.0.0-rc.9`** (`package.json`). Também comparei com `2.3.8`, `main` e `2.4.0-rc2`.
> Fontes: código-fonte das tags citadas no repositório oficial e código-fonte do Baileys na tag `v7.0.0-rc.9`. A documentação oficial (`doc.evolution-api.com`) só descreve o endpoint `connectionState` e lista o evento `CONNECTION_UPDATE`; não documenta motivos nem reconexão. Por isso, quase tudo abaixo vem do código.

Abreviações nos links:
- `EVO` = `https://github.com/EvolutionAPI/evolution-api/blob/2.3.7`
- `BAI` = `https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9`
- `SVC` = `EVO/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts`

## Resumo executivo

1. **Queda passageira não gera `close` no webhook.** Quando o socket fecha com um código "recuperável", a Evolution 2.3.7 reconecta **na hora, sem atraso e sem avisar**. O webhook só recebe o `CONNECTION_UPDATE` com `state: "connecting"` do novo socket e, depois, `state: "open"`. ([SVC#L426-L432](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L426-L432))
2. **Queda definitiva gera `close` com `statusReason`.** Os códigos **401** (`loggedOut`), **403** (`forbidden`), **402** e **406** não reconectam. Nesses casos a Evolution grava `connectionStatus: close` e o motivo no banco, **apaga a sessão** (credenciais) e emite `STATUS_INSTANCE` e `CONNECTION_UPDATE` com `state: "close"`. Só o treinador resolve, pareando de novo. ([SVC#L426-L464](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L426-L464))
3. **Na queda passageira, o motivo não chega ao webhook.** O `connecting` sai com `statusReason: 200`, porque o evento do Baileys que o gera não traz `lastDisconnect`. O motivo real (408, 428, 440, 500, 515…) fica só na memória e no log.
4. **Regra proposta:** `close` com 401/403/402/406 (ou `STATUS_INSTANCE` `closed`) leva a **Aviso imediato**, sem espera. Já `connecting` sem `open` em seguida liga um **temporizador de carência** (sugestão: 10 minutos; ver seção 5). Ao fim do prazo, se não voltou, conta como "caído". Isso vale também para um loop de reconexão sem fim.
5. **Os webhooks não bastam.** Eles podem se perder (10 tentativas e desiste) e não há sinal de "servidor Evolution caiu". É preciso uma **reconciliação periódica** com `GET /instance/connectionState/{inst}`. Atenção: `fetchInstances` lê o **banco**, que continua `open` durante uma queda passageira.
6. **Cuidado ao atualizar para a 2.4.x.** Na `2.4.0-rc2`, o código **408** (perda de conexão por rede) passa a ser tratado como definitivo e apaga a sessão. Com isso, uma oscilação de rede exigiria parear de novo. Manter a 2.3.7 fixada e revisar esse ponto antes de subir.

---

## 1. De onde vêm os sinais

O Baileys emite `connection.update` com `connection` = `connecting` | `open` | `close`. No `close`, o evento traz `lastDisconnect.error`, um `Boom` cujo `output.statusCode` é um `DisconnectReason`. A Evolution trata isso em `connectionUpdate()` ([SVC#L334-L521](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L334-L521)).

O estado em memória da instância é `{ state, statusReason }`, com `state` = `open` | `connecting` | `close` | `refused` ([EVO/src/api/types/wa.types.ts#L128-L132](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/types/wa.types.ts#L128-L132)). A cada `connection.update`, ele vira `{ state: connection, statusReason: lastDisconnect?.error?.output?.statusCode ?? 200 }` ([SVC#L419-L424](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L419-L424)).

### O que a Evolution faz em cada transição (2.3.7)

| Transição do Baileys | Ação da Evolution | Webhook emitido | Banco (`Instance`) |
|---|---|---|---|
| `connecting` | nada além de repassar | `CONNECTION_UPDATE` `{state:"connecting", statusReason:200}` ([SVC#L518-L520](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L518-L520)) | inalterado |
| `open` | grava dono, nome, foto | `CONNECTION_UPDATE` `{state:"open", statusReason:200, wuid, profileName, profilePictureUrl}` ([SVC#L509-L515](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L509-L515)) | `connectionStatus: open` |
| `close` com código **recuperável** | `connectToWhatsapp()` imediatamente, sem delay nem limite de tentativas | **nenhum** para o `close`; o novo socket emite `connecting` | **inalterado** (continua `open`) |
| `close` com **401, 403, 402, 406** | apaga a sessão (`logout.instance` → `cleaningUp`) e encerra o socket | `STATUS_INSTANCE` `{status:"closed", disconnectionReasonCode, disconnectionAt, disconnectionObject}` + `LOGOUT_INSTANCE` (data `null`) + `CONNECTION_UPDATE` `{state:"close", statusReason:<código>}` | `connectionStatus: close`, `disconnectionReasonCode`, `disconnectionAt`, `disconnectionObject` |
| QR/pairing atinge `QRCODE_LIMIT` (padrão 30) | faz logout e põe o estado em `close` | `QRCODE_UPDATED` `{message:"QR code limit reached…", statusCode:500}` + `CONNECTION_UPDATE` `{state:"refused", statusReason:428}` ([SVC#L336-L362](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L336-L362)) | — |

Detalhes:
- A lista de códigos que não reconectam está fixa no código: `[DisconnectReason.loggedOut, DisconnectReason.forbidden, 402, 406]` ([SVC#L428](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L428)). Não há variável de ambiente para mudá-la.
- `cleaningUp` põe `connectionStatus: close` no banco, apaga a pasta da instância e as linhas de `Session`, e limpa o Redis ([EVO/src/api/services/monitor.service.ts#L159-L189](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/services/monitor.service.ts#L159-L189)). **Depois de 401/403/402/406, a instância precisa de um novo pareamento** (`GET /instance/connect/{inst}?number=...`). A instância em si não é apagada.
- O **logout pedido pela própria plataforma** (`DELETE /instance/logout/{inst}`) chama `client.logout()`, que no Baileys termina com `statusCode: 401` ([BAI/src/Socket/socket.ts#L708-L732](https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9/src/Socket/socket.ts#L708-L732)). Por isso também gera `close`/401. O receptor precisa saber que foi a plataforma que pediu (marcar antes de chamar), para não avisar o treinador sobre uma ação dele mesmo.
- Na queda passageira, `stateConnection` fica `close` por alguns instantes, até o novo socket emitir `connecting`. Nesse intervalo, `connectionState` pode responder `close` sem que nenhum webhook `close` tenha saído.

## 2. Códigos `DisconnectReason` (Baileys 7.0.0-rc.9)

Enum em [BAI/src/Types/index.ts#L27-L38](https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9/src/Types/index.ts#L27-L38). As origens estão em [BAI/src/Socket/socket.ts](https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9/src/Socket/socket.ts).

| Código | Nome | Quando o Baileys usa | Evolution 2.3.7 | Classificação para o produto |
|---|---|---|---|---|
| 401 | `loggedOut` | `CB:failure` com `reason=401` (aparelho desvinculado no celular ou sessão invalidada pelo WhatsApp), `logout()` intencional | **não reconecta**, apaga sessão | **Definitivo**: treinador precisa parear de novo |
| 403 | `forbidden` | `CB:failure`/stream error com código 403 | **não reconecta**, apaga sessão | **Definitivo**. Na prática costuma indicar número banido ou restrito, mas o Baileys não documenta o significado |
| 402, 406 | (sem nome no enum) | vêm do servidor via `CB:failure` (`statusCode: +node.attrs.reason`, [socket.ts#L962-L965](https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9/src/Socket/socket.ts#L962-L965)) | **não reconecta**, apaga sessão | **Definitivo**. Nem a Evolution nem o Baileys documentam o significado |
| 408 | `connectionLost` / `timedOut` | keep-alive sem resposta por mais de `keepAliveIntervalMs + 5s` ([socket.ts#L675-L677](https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9/src/Socket/socket.ts#L675-L677)); timeouts; QR esgotado (`QR refs attempts ended`) | reconecta | **Passageiro** (rede) |
| 428 | `connectionClosed` | WebSocket fechado ou `xmlstreamend` do servidor ([socket.ts#L835-L838](https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9/src/Socket/socket.ts#L835-L838)) | reconecta | **Passageiro** |
| 440 | `connectionReplaced` | stream error `conflict` ([BAI/src/Utils/generics.ts#L351-L363](https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9/src/Utils/generics.ts#L351-L363)): outra conexão com as mesmas credenciais | reconecta (pode entrar em loop) | **Suspeito**: duas Evolutions ou dois processos com a mesma sessão |
| 500 | `badSession` | stream error sem código conhecido (padrão de `getErrorCodeFromStreamError`) | reconecta | Passageiro na maioria das vezes. Se repetir, a sessão está corrompida |
| 503 | `unavailableService` | servidor WhatsApp indisponível | reconecta | **Passageiro** |
| 515 | `restartRequired` | logo depois do pareamento (o README do Baileys diz que o primeiro `connection.update` pede para reiniciar o socket, [BAI/README.md#L397](https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9/README.md#L397)) | reconecta | **Normal** no fluxo de pareamento |
| 411 | `multideviceMismatch` | `downgrade_webclient` | reconecta | Raro |

Parâmetros do socket que a Evolution usa e que limitam a detecção: `keepAliveIntervalMs: 30_000`, `connectTimeoutMs: 30_000`, `qrTimeout: 45_000` ([SVC#L655-L657](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L655-L657)). Em uma queda de rede, o Baileys leva **até cerca de 35 s** para perceber (408) e cada tentativa de conexão tem **30 s** de timeout.

## 3. Webhook: formato e como assinar

Envelope enviado pelo webhook ([EVO/src/api/integrations/event/webhook/webhook.controller.ts#L93-L103](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/event/webhook/webhook.controller.ts#L90-L101)):

```json
{
  "event": "connection.update",
  "instance": "<nome da instância>",
  "data": { "instance": "<nome>", "state": "close", "statusReason": 401 },
  "destination": "...",
  "date_time": "2026-12-05T10:00:00.000Z",
  "sender": "5511...@s.whatsapp.net",
  "server_url": "...",
  "apikey": null
}
```

- `event` vem em minúsculas com ponto (`connection.update`, `status.instance`, `logout.instance`), não no formato `CONNECTION_UPDATE`.
- `date_time` é a hora **local do servidor** formatada com sufixo `Z` (o código subtrai o fuso antes do `toISOString()`, [EVO/src/api/services/channel.service.ts#L443-L445](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/services/channel.service.ts#L443-L445)). Não serve como UTC confiável. Use a hora de recebimento.
- **Webhook global x por instância**: o webhook global só envia eventos que têm `WEBHOOK_EVENTS_<EVENTO>` no `env` ([EVO/src/config/env.config.ts#L752-L783](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/config/env.config.ts#L752-L783)). Existe `CONNECTION_UPDATE`, mas **não existem `STATUS_INSTANCE` nem `LOGOUT_INSTANCE`**. Esses dois só chegam pelo webhook **por instância**, onde a lista de eventos aceitos os inclui ([EVO/src/api/integrations/event/event.controller.ts#L138-L170](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/event/event.controller.ts#L138-L170)). Com o webhook global, o sinal de queda definitiva é o `CONNECTION_UPDATE` com `state: "close"`, e ele basta.
- O receptor deve guardar o último `statusReason` não-200 visto, porque o `connecting` seguinte vem com 200.
- Entrega: 10 tentativas com backoff exponencial e jitter, sem retry para 400/401/403/404/422. Depois disso, o evento se perde ([env.config.ts#L788-L797](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/config/env.config.ts#L787-L796)). Os eventos de uma instância não têm número de sequência; a ordem pode trocar quando há retry.

## 4. Endpoints para consultar o estado

| Endpoint | Fonte do dado | O que retorna | Uso |
|---|---|---|---|
| `GET /instance/connectionState/{inst}` | **memória** (`waInstances[inst].connectionStatus.state`) ([EVO/src/api/controllers/instance.controller.ts#L393-L400](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/controllers/instance.controller.ts#L393-L400)) | `{ instance: { instanceName, state } }`, com `state` em `open` \| `connecting` \| `close`. **Sem** `statusReason` | estado ao vivo; reconciliação |
| `GET /instance/fetchInstances?instanceName=...` | **banco** ([monitor.service.ts#L86-L128](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/services/monitor.service.ts#L86-L128)) | linha `Instance` com `connectionStatus`, `disconnectionReasonCode`, `disconnectionAt`, `disconnectionObject` | motivo e hora da última queda **definitiva** |

- Na queda passageira, o banco não muda. `fetchInstances` continua dizendo `open` enquanto a instância reconecta. Para estado ao vivo, use `connectionState`.
- Se o processo da Evolution reiniciar, as instâncias com `open`/`connecting` no banco reconectam sozinhas; as com `close` ficam paradas ([monitor.service.ts#L296-L305](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/services/monitor.service.ts#L296-L305)). Quando o servidor fica fora do ar, a instância só emite `connecting`/`open` ao voltar. **Não há evento "servidor caiu".** Detectar isso cabe à reconciliação (erro de rede ou 5xx ao chamar `connectionState`).
- Uma instância que não existe em memória responde 404 (`instance.guard.ts`).

## 5. Como diferenciar queda passageira de desconexão que exige o treinador

**Queda definitiva (exige o treinador), sem carência:**
- `CONNECTION_UPDATE` com `state: "close"`. Na 2.3.7, um `close` só sai pelo webhook no caminho sem reconexão, então ele sempre traz `statusReason` 401, 402, 403 ou 406.
- ou `STATUS_INSTANCE` `status: "closed"` (webhook por instância);
- e **não** foi a plataforma que pediu o logout.
- 401 → "O WhatsApp foi desconectado. Conecte de novo."; 403/402/406 → mesma ação, mas com texto que mencione possível bloqueio do número pelo WhatsApp. Não afirmar que houve ban: a fonte não garante.

**Queda passageira (a Evolution tenta sozinha):**
- `CONNECTION_UPDATE` `connecting` depois de um `open`, seguido de `open`.

**Quanto esperar.** Não há número em fonte primária. A estimativa abaixo é derivada dos timeouts do código:
- detecção de queda de rede: até ~35 s;
- cada tentativa de reconexão: até 30 s de timeout, e na 2.3.7 a próxima começa imediatamente;
- uma oscilação comum (rede, deploy da Evolution, 515/428) se resolve, portanto, em **segundos a ~1–2 minutos**.

Proposta (decisão de produto, não da fonte): **carência de 10 minutos** a partir do **primeiro** estado não-`open`. Não reiniciar o relógio a cada novo `connecting`, porque em loop de 440/500 a Evolution emite `connecting` sem parar. Se o estado não voltar a `open` nesse prazo, gerar o Aviso e o e-mail uma única vez. Quando voltar a `open`, encerrar o Aviso (opcionalmente com notificação "voltou"). Valores menores, como 5 minutos, também se justificam pelos timeouts acima. Vale medir em produção.

**Envio durante a carência.** Segurar a fila de envios da instância enquanto `state != open`, como já recomendava a pesquisa da #3. Em queda definitiva, pausar a fila até o novo pareamento.

### Máquina de estados sugerida para o receptor

```
open ──connecting──▶ oscilando (início = agora, timer 10 min)
oscilando ──open──▶ open (cancela timer)
oscilando ──timer expira──▶ caído (Aviso + e-mail)
qualquer ──close 401/402/403/406 (não solicitado)──▶ desconectado (Aviso + e-mail imediatos)
caído/desconectado ──open──▶ open (fecha Aviso)
```

Reconciliação: a cada 2–5 minutos, chamar `connectionState` de cada instância que a plataforma acha `open` ou `oscilando`. Se divergir do que se sabe, tratar como se o webhook correspondente tivesse chegado. Se a Evolution não responder, marcar todas como `oscilando` (o temporizador cobre o caso). Em `close` descoberto pela reconciliação, consultar `fetchInstances` para obter `disconnectionReasonCode`.

## 6. Mudanças em versões posteriores (atenção ao atualizar)

- `2.3.8` e `main` (em 2026-12-05): mesma lógica da 2.3.7 (`codesToNotReconnect` idêntico).
- `2.4.0-rc2` ([whatsapp.baileys.service.ts#L487-L560](https://github.com/EvolutionAPI/evolution-api/blob/2.4.0-rc2/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L487-L560)):
  - reconexão com **atraso de 3 s**;
  - **408 entra na lista de "não reconectar"** (comentário cita a issue #2501). Como esse caminho apaga a sessão, uma perda de rede (keep-alive) faria o número exigir novo pareamento. Isso mudaria a regra da seção 5: 408 viraria "definitivo".
  - não reconecta se a instância está sendo apagada ou se a conexão inicial fechou antes do primeiro QR.
- Recomendação: manter a versão fixada (`2.3.7`). Antes de subir para 2.4.x, revisar esse trecho e testar uma queda de rede.

## 7. Lacunas (sem fonte primária)

- Significado exato de 402, 403 e 406 vindos do WhatsApp (ban, restrição temporária, conta suspensa). Nem Baileys nem Evolution documentam; a associação "403 ≈ ban" é empírica.
- Tempo de carência ideal: nenhuma fonte dá número; o valor proposto deriva dos timeouts do código.
- Se o WhatsApp desvincula sozinho um aparelho que ficou muito tempo offline (o celular principal sem internet por dias), isso chega como 401. Não há fonte primária sobre o prazo.

## Fontes

- Evolution API 2.3.7, `whatsapp.baileys.service.ts`: [connectionUpdate](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L334-L521), [socketConfig](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L637-L690), [logoutInstance](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts#L267-L300)
- Evolution API 2.3.7, [instance.controller.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/controllers/instance.controller.ts), [monitor.service.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/services/monitor.service.ts), [webhook.controller.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/event/webhook/webhook.controller.ts), [event.controller.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/event/event.controller.ts), [env.config.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/config/env.config.ts), [wa.types.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/types/wa.types.ts), [schema Postgres](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/prisma/postgresql-schema.prisma)
- Evolution API 2.4.0-rc2, [whatsapp.baileys.service.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.4.0-rc2/src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts)
- Documentação Evolution: [connectionState](https://doc.evolution-api.com/v2/api-reference/instance-controller/connection-state), [webhooks](https://doc.evolution-api.com/v2/en/configuration/webhooks)
- Baileys v7.0.0-rc.9: [DisconnectReason](https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9/src/Types/index.ts#L27-L38), [socket.ts](https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9/src/Socket/socket.ts), [generics.ts](https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9/src/Utils/generics.ts#L351-L372), [README (exemplo de reconexão)](https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc.9/README.md)
