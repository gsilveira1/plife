# Meta Cloud API: qualidade, limite de mensagens e status de templates

Pesquisa da issue [#18](https://github.com/gsilveira1/plife/issues/18). Fontes consultadas em 05/12/2026, todas na documentação oficial da Meta (developers.facebook.com). Alimenta os Alertas de operação e o status de template no admin.

## Resposta curta

| O que | Webhook (campo de assinatura) | Consulta na Graph API |
|---|---|---|
| Limite de mensagens (faixa) | `business_capability_update` (subiu ou desceu), `account_alerts` (aumento negado ou adiado), `phone_number_quality_update` (só `ONBOARDING` e `THROUGHPUT_UPGRADE`) | `GET /{PHONE_NUMBER_ID}?fields=whatsapp_business_manager_messaging_limit` |
| Nota de qualidade do número | **Não há webhook** para mudança da nota do número | `GET /{PHONE_NUMBER_ID}?fields=quality_rating` (e `health_status`) |
| Throughput (mps) | `phone_number_quality_update` com `event = THROUGHPUT_UPGRADE` | `GET /{PHONE_NUMBER_ID}?fields=throughput` |
| Status do template e motivo | `message_template_status_update` | `GET /{WABA_ID}/message_templates?status=...` ou `GET /{TEMPLATE_ID}?fields=status` |
| Nota de qualidade do template | `message_template_quality_update` | filtro `quality_score` em `GET /{WABA_ID}/message_templates` |
| Categoria do template | `template_category_update` | campo `category` |

Forma recomendada: assinar os webhooks acima e, além disso, rodar uma **reconciliação periódica** pela Graph API, porque (1) a nota do número não tem webhook, (2) webhooks podem se perder e (3) parte dos campos está em transição de versão. O limite de chamadas da API de gestão (200 ou 5000 por hora por WABA) comporta isso com folga.

## 1. Mudança de 2025: o limite agora é do portfólio, e qualidade baixa não derruba mais o limite

Desde 07/10/2025 o limite de mensagens é calculado **no portfólio empresarial (business portfolio)** e compartilhado por todos os números dele. ([Upcoming changes to messaging limits](https://developers.facebook.com/documentation/business-messaging/whatsapp/upcoming-messaging-limits-changes/), hoje marcada como só referência porque a mudança já está em vigor.)

- Faixas: 250 (portfólio novo), 2.000, 10.000, 100.000 e ilimitado. O limite conta **destinatários únicos** que recebem mensagens fora da janela de atendimento de 24 h, numa janela móvel de 24 h. ([Messaging limits](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits))
- Para sair de 250 e ir a 2.000: verificar a empresa, ou ser verificado pelo parceiro, ou enviar 2.000 mensagens entregues fora da janela a destinatários únicos em 30 dias usando templates de alta qualidade. Depois disso a Meta analisa a qualidade e aprova ou nega. (mesma fonte)
- Escalonamento automático a partir de 2.000: sobe uma faixa em até 6 h se as mensagens forem de alta qualidade em todos os números e templates e se o portfólio usou pelo menos metade do limite nos últimos 7 dias. (mesma fonte)
- **O estado "Flagged" deixou de existir e queda de qualidade não rebaixa mais o limite.** A qualidade continua contando para subir (exige nota Média ou Alta). ([Upcoming changes](https://developers.facebook.com/documentation/business-messaging/whatsapp/upcoming-messaging-limits-changes/))

Consequência para o `plife`: a nota de qualidade não é mais um "aviso de que o limite vai cair", e sim (a) um sinal de que o crescimento do limite vai travar e (b) um indicador de risco de bloqueio por spam (ver seção 5).

## 2. Limite de mensagens

### Consulta

```
GET https://graph.facebook.com/v24.0/{PHONE_NUMBER_ID}?fields=whatsapp_business_manager_messaging_limit
```

- `whatsapp_business_manager_messaging_limit` dá o limite do portfólio e pode ser pedido no portfólio, no WABA ou no número (direto ou por expansão de campo). ([Messaging limits](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits), [Upcoming changes](https://developers.facebook.com/documentation/business-messaging/whatsapp/upcoming-messaging-limits-changes/))
- `messaging_limit_tier` está **obsoleto**; não usar. (mesma fonte)

### Webhook `business_capability_update`

Dispara quando o WABA é criado ou quando uma capacidade do WABA ou do portfólio (limite de mensagens, limite de números) sobe **ou desce**. ([referência](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/business_capability_update))

```json
{
  "object": "whatsapp_business_account",
  "entry": [{
    "id": "<WABA_ID>",
    "time": 1739321024,
    "changes": [{
      "field": "business_capability_update",
      "value": {
        "max_daily_conversations_per_business": "TIER_2K",
        "max_phone_numbers_per_waba": 25
      }
    }]
  }]
}
```

- `max_daily_conversations_per_business`: `TIER_250`, `TIER_2K`, `TIER_10K`, `TIER_100K`, `TIER_UNLIMITED`. A referência declara o tipo como inteiro, mas lista strings e o exemplo traz `2000`; o parser deve aceitar os dois.
- `max_daily_conversation_per_phone` (250, 2000, 10000, 100000, -1 = ilimitado) está obsoleto e "será removido em fevereiro de 2026"; ignorar.

### Webhook `account_alerts`

Avisa quando o pedido de aumento é negado ou adiado. ([referência](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/account_alerts))

```json
"value": {
  "entity_type": "BUSINESS",
  "entity_id": "<ID>",
  "alert_info": {
    "alert_severity": "WARNING",
    "alert_status": "ACTIVE",
    "alert_type": "INCREASED_CAPABILITIES_ELIGIBILITY_DEFERRED",
    "alert_description": "..."
  }
}
```

- `alert_type`: `INCREASED_CAPABILITIES_ELIGIBILITY_DEFERRED` (falta sinal, verificação recusada ou **qualidade baixa demais**), `..._FAILED` (atividade passada impede), `..._NEED_MORE_INFO` (pede mais dados, ex. verificação de identidade), além de `OBA_APPROVED`, `OBA_REJECTED`, `PROFILE_PICTURE_LOST`.
- `alert_severity`: `CRITICAL`, `WARNING`, `INFORMATIONAL`. `entity_type`: `BUSINESS`, `PHONE_NUMBER`, `CURRENT_STATUS_ID`.
- Qualidade baixa aparece só no texto de `alert_description` ("Your messaging quality was too low to unlock more capabilities at this time"), sem campo próprio.

### Webhook `phone_number_quality_update`

Apesar do nome, hoje ele **não informa a nota de qualidade**. A lista de webhooks o descreve como "mudanças no nível de throughput do número". ([overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview/), [referência](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/phone_number_quality_update))

```json
"value": {
  "display_phone_number": "15550783881",
  "event": "THROUGHPUT_UPGRADE",
  "max_daily_conversations_per_business": "TIER_UNLIMITED"
}
```

- `event`: só `ONBOARDING` (número ainda em registro) e `THROUGHPUT_UPGRADE`. Os antigos `FLAGGED`/`UNFLAGGED`/`DOWNGRADE`/`UPGRADE` não aparecem mais na referência.
- Faixas possíveis: `TIER_50`, `TIER_250`, `TIER_2K`, `TIER_10K`, `TIER_100K`, `TIER_UNLIMITED`, `TIER_NOT_SET` (número ainda não enviou nada).
- `current_limit` e `old_limit` estão obsoletos (remoção anunciada para fevereiro de 2026); usar `max_daily_conversations_per_business`. O exemplo oficial ainda mostra `current_limit`, então o parser deve tolerar os dois.

## 3. Nota de qualidade e throughput do número

### Qualidade

- Campo `quality_rating` em `GET /{PHONE_NUMBER_ID}`. O exemplo oficial devolve `"quality_rating": "GREEN"`; outros exemplos mostram `NA` e `UNKNOWN`. ([Business phone numbers](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers))
- A página de throughput se refere à nota do número como `quality_score` `YELLOW` = "Medium quality rating". ([Throughput](https://developers.facebook.com/documentation/business-messaging/whatsapp/throughput/)) Ou seja: a escala é `GREEN` (alta), `YELLOW` (média), `RED` (baixa), mais `UNKNOWN`/`NA`. **Não encontrei uma página atual que liste o enum completo do número**; o enum `GREEN/YELLOW/RED/UNKNOWN` está documentado para templates (seção 4). Tratar valores desconhecidos sem quebrar.
- **Não há webhook** que avise mudança da nota do número. Precisa de consulta periódica.
- Campo `status` do número: precisa estar `CONNECTED` para enviar e receber. A referência do Graph descreve o campo como "status operacional (ex. connected, rate limited, warned)", sem listar o enum. ([Business phone numbers](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers), [Graph API: phone number current status](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account-to-number-current-status/))
- `name_status` (beta): `APPROVED`, `AVAILABLE_WITHOUT_REVIEW`, `DECLINED`, `EXPIRED`, `PENDING_REVIEW`, `NONE`. Resultado da revisão do nome de exibição vem pelo webhook `phone_number_name_update`.

### `health_status`: o melhor resumo para "consigo enviar?"

`GET /{NODE_ID}?fields=health_status` funciona no WABA, no número e no template. ([Health status](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/health-status/))

- `health_status.can_send_message`: `AVAILABLE`, `LIMITED` (com `additional_info` explicando, ex. nome de exibição não aprovado limita volume) ou `BLOCKED` (com `errors[]`: `error_code`, `error_description`, `possible_solution`).
- `entities[]` traz o estado de cada nó (`PHONE_NUMBER`, `MESSAGE_TEMPLATE`, `WABA`, `BUSINESS`, `APP`). O geral é `BLOCKED` se algum nó estiver bloqueado, senão `LIMITED` se algum estiver limitado.
- Também não tem webhook; entra na reconciliação.

### Throughput

- Padrão 80 mensagens/s por número; até 1.000 mps por upgrade automático (exige portfólio ilimitado, 100 mil+ destinatários únicos fora da janela em 24 h e nota Média ou Alta). Número que também usa o app WhatsApp Business fica fixo em 20 mps. ([Throughput](https://developers.facebook.com/documentation/business-messaging/whatsapp/throughput/))
- Consulta: `GET /{PHONE_NUMBER_ID}?fields=throughput`. Aviso de upgrade: `phone_number_quality_update` com `THROUGHPUT_UPGRADE`.

## 4. Status, motivo e qualidade de cada template

### Webhook `message_template_status_update`

([referência](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/message_template_status_update))

```json
{
  "object": "whatsapp_business_account",
  "entry": [{
    "id": "<WABA_ID>",
    "time": 1700000000,
    "changes": [{
      "field": "message_template_status_update",
      "value": {
        "event": "PAUSED",
        "message_template_id": 123456789,
        "message_template_name": "lembrete_treino",
        "message_template_language": "pt_BR",
        "message_template_category": "UTILITY",
        "reason": "NONE",
        "other_info": { "title": "FIRST_PAUSE", "description": "..." }
      }
    }]
  }]
}
```

- `event`: `APPROVED`, `REJECTED`, `PENDING`, `PAUSED`, `DISABLED`, `REINSTATED`, `FLAGGED`, `IN_APPEAL`, `LIMIT_EXCEEDED`, `LOCKED`, `ARCHIVED`, `UNARCHIVED`, `PENDING_DELETION`, `DELETED`.
- `reason`: `ABUSIVE_CONTENT`, `INCORRECT_CATEGORY`, `INVALID_FORMAT`, `PROMOTIONAL`, `SCAM`, `TAG_CONTENT_MISMATCH`, `CATEGORY_NOT_AVAILABLE` (obsoleto), `NONE` (template pausado) ou `null` (agendado para exclusão).
- Campos condicionais:
  - `rejection_info.reason` e `rejection_info.recommendation`: só em rejeição por `INVALID_FORMAT`. Para os outros motivos o "porquê" é só o código em `reason`.
  - `other_info.title` (`FIRST_PAUSE`, `SECOND_PAUSE`, `RATE_LIMITING_PAUSE`, `UNPAUSE`, `DISABLED`) e `other_info.description` (texto livre).
  - `disable_info.disable_date`: só quando desativado.
- Template arquivado é excluído após 28 dias se não for desarquivado.

### Pausa e desativação

([Template pausing](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-pausing/))

- Template com qualidade baixa (`quality_score` `RED`) é pausado: 1a vez por 3 h, 2a vez por 6 h, 3a vez é **desativado**. Aviso por WhatsApp Manager, e-mail e webhook `message_template_status_update`.
- Template desativado pode ser editado e reenviado para aprovação. Existe `POST /{TEMPLATE_ID}/unpause` para pedir a retomada.

### Webhook `message_template_quality_update`

Chega antes da pausa, quando a nota muda; serve para alertar cedo. ([referência](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/message_template_quality_update/))

```json
"value": {
  "previous_quality_score": "GREEN",
  "new_quality_score": "YELLOW",
  "message_template_id": 123456789,
  "message_template_name": "lembrete_treino",
  "message_template_language": "pt_BR"
}
```

Valores: `GREEN` (alta), `YELLOW` (média), `RED` (baixa), `UNKNOWN` (ainda sem avaliação). No WhatsApp Manager aparecem como "Active - High/Medium/Low Quality" e "Quality pending"; Medium e Low ainda enviam, Paused e Disabled não. ([Template fundamentals](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview))

Mudança de categoria (ex. Meta reclassifica UTILITY como MARKETING, o que muda o preço) chega por `template_category_update`. ([overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview/))

### Consulta

`GET /{WABA_ID}/message_templates` ([referência](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/)):

- Filtros: `status` (`APPROVED`, `IN_APPEAL`, `PENDING`, `REJECTED`, `PENDING_DELETION`, `DELETED`, `DISABLED`, `PAUSED`, `LIMIT_EXCEEDED`, `ARCHIVED`), `quality_score` (`GREEN`, `YELLOW`, `RED`, `UNKNOWN`), `category`, `name`, `language`, `since`/`until` (por `last_updated_time`).
- Paginação por cursor (`paging.cursors.after`, `limit`). `summary=total_count,message_template_count,message_template_limit`.
- Um template: `GET /{TEMPLATE_ID}?fields=status`.
- Permissão: `whatsapp_business_management`; token de usuário, System User ou Business Integration System User. Só com `whatsapp_business_messaging` as operações de gestão falham com erro `200`. ([Template management](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-management))
- Ponto aberto: a referência do edge mostra só `name, components, language, status, category, id` na resposta. Não confirmei na documentação que `quality_score` e `rejected_reason` possam ser pedidos em `fields`. Vale testar contra a API real; se não vierem, o filtro `quality_score=RED` já resolve a reconciliação.

## 5. Erros de envio que sinalizam problema de qualidade ou limite

([Error codes](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes))

| Código | Significado | O que fazer no `plife` |
|---|---|---|
| `131048` | Restrição de quantas mensagens o número pode enviar; geralmente por bloqueios ou denúncias de spam | Alerta crítico de qualidade; checar `quality_rating` e `health_status` |
| `131049` | Não entregue "para manter o engajamento saudável do ecossistema" (marketing) | Não reenviar antes de 24 h |
| `131064` | Limite atingido por violação de classificação de template (desde abr/2026) | Alerta; revisar categorias; libera sozinho após o período de punição |
| `132015` | Template pausado por qualidade baixa | Marcar template como pausado; não reenviar |
| `132016` | Template desativado após pausas repetidas | Marcar como desativado; criar template novo |
| `132001` | Template não existe no idioma ou não aprovado | Erro de configuração |
| `132007` | Conteúdo do template viola política | Erro de template |
| `131056` | Muitas mensagens ao mesmo destinatário em pouco tempo | Recuar para aquele destinatário |
| `130429` | Throughput (mps) atingido | Retry com backoff |
| `131057` | Conta em manutenção (pode ocorrer no upgrade de throughput, até ~1 min) | Retry |
| `368`, `131031` | WABA restrito ou desativado por violação de política | Alerta crítico; `health_status` traz o motivo |
| `130497` | WABA impedido de enviar para certos países | Alerta |
| `4`, `80007`, `80008` | Limite de chamadas da app / do WABA / da API de gestão | Backoff |

A documentação de limites de mensagens não define um código específico para "faixa diária esgotada"; o mais próximo é `131048`/`131064`. Esses erros chegam tanto na resposta síncrona do `POST /messages` quanto no webhook `messages` (status `failed` com `errors[]`). ([Errors messages webhook](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/errors/))

## 6. Limite de chamadas da Graph API

API de gestão do WhatsApp (Business Management): **200 requisições por hora, por app, por WABA**; sobe para **5.000/h** quando o WABA está ativo (tem ao menos um número registrado). Uso no header `X-Business-Use-Case-Usage`; estouro devolve `80008`. ([Graph API rate limiting](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/))

Uma reconciliação de 15 em 15 minutos (1 chamada do número com `fields=quality_rating,status,throughput,whatsapp_business_manager_messaging_limit,health_status` + poucas páginas de templates) gasta perto de 10 chamadas por hora.

## 7. Recomendação para o `plife`

1. **Assinar no app** (App Dashboard > WhatsApp > Webhooks) os campos `message_template_status_update`, `message_template_quality_update`, `template_category_update`, `business_capability_update`, `account_alerts`, `phone_number_quality_update` e `account_update` (violações de política, desligamento). O app precisa estar inscrito no WABA (`POST /{WABA_ID}/subscribed_apps`). ([Webhooks overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview/), [Webhook overrides](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/override))
2. **Gravar o último estado conhecido** (número: `quality_rating`, `status`, faixa, throughput, `health_status`; template: `status`, `reason`, `quality_score`, `category`, datas) e gerar alerta na **transição**, não a cada evento.
3. **Reconciliação periódica** (sugestão: 15 min) pela Graph API, porque a nota do número e o `health_status` não têm webhook e webhooks podem se perder. A reconciliação também dispara alerta quando acha diferença.
4. **Tratar os erros da seção 5** no envio: `132015`/`132016` atualizam o status do template na hora; `131048`, `131064`, `368`, `131031` viram alerta crítico e disparam uma reconciliação imediata.
5. **Parsers tolerantes**: aceitar campos novos e obsoletos (`current_limit` x `max_daily_conversations_per_business`; inteiro x `TIER_*`) e enums desconhecidos.

Sugestão de severidade para os Alertas de operação:

- Crítico: `health_status` `BLOCKED`; número fora de `CONNECTED`; erros `131048`, `368`, `131031`, `131064`; template usado em produção `DISABLED`.
- Aviso: `quality_rating` caiu para `YELLOW`/`RED`; template `PAUSED` ou `quality_score` `RED`; `account_alerts` com `INCREASED_CAPABILITIES_ELIGIBILITY_*`; `health_status` `LIMITED`; `template_category_update`.
- Informativo: faixa subiu (`business_capability_update`), `THROUGHPUT_UPGRADE`, template `APPROVED`/`REINSTATED`.

## Pontos em aberto

- Enum completo de `quality_rating` do número na documentação atual (os exemplos mostram `GREEN`, `NA`, `UNKNOWN`; a página de throughput usa `YELLOW`).
- Se `quality_score` e `rejected_reason` podem ser lidos via `fields` no template (testar na API).
- Enum completo de `status` do número (`CONNECTED` é o único confirmado; a referência cita "rate limited" e "warned").
