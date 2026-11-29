# Preço e regras de templates da WhatsApp Cloud API no Brasil

Pesquisa da issue [#14](https://github.com/gsilveira1/plife/issues/14), feita em 29/11/2026.

Cenário: um número de WhatsApp da plataforma, compartilhado por todos os tenants, na Cloud API oficial da Meta, ligado à Evolution API v2.3.7 pela integração `WHATSAPP-BUSINESS`. Enviamos só notificações transacionais (link de anamnese, ficha nova, ficha vencendo). O texto é fixo; o tenant só preenche as variáveis (nome do aluno, link, nome do tenant). Cotas mensais: FREE 100, START 500, PRO 2.000, STUDIO sem limite. A plataforma paga a Meta.

Legenda:
- **[confirmado]**: está em fonte primária (docs da Meta ou código da Evolution na tag 2.3.7).
- **[não confirmado]**: não achei em fonte primária. A fonte é secundária ou é uma inferência nossa, e o caso é explicado ao lado.

## Resumo

1. **Desde 01/10/2026 nenhuma mensagem nossa é grátis.** Template de utilidade passou a ser cobrado também dentro da janela de atendimento de 24h, e as mensagens de serviço (texto livre) passaram a ser cobradas depois das 1.000 grátis por número por mês. **[confirmado]**
2. **Utilidade no Brasil custa cerca de US$ 0,0068 por mensagem entregue** (0,68 centavo de dólar), e serviço custa o mesmo. **[confirmado]** Marketing custa cerca de US$ 0,0625. **[não confirmado]**, porque só aparece em fontes secundárias.
3. **Custo por tenant com a cota cheia, a US$ 0,0068:** FREE US$ 0,68, START US$ 3,40, PRO US$ 13,60. Se a Meta reclassificar o template para marketing, os valores ficam quase 9 vezes maiores: US$ 6,25, US$ 31,25 e US$ 125,00.
4. **O STUDIO "sem limite" é um risco.** O custo cresce sem teto. Além disso, o limite de envio é da conta inteira (o business portfolio): é contado em destinatários únicos por 24h e começa em 250. Um tenant grande pode consumir a capacidade e a nota de qualidade de todos. **Recomendação: dar ao STUDIO uma cota alta de uso justo** (sugestão: 10.000 por mês, cerca de US$ 68), e não deixá-lo sem limite.
5. A Evolution v2.3.7 envia templates e cria, edita, lista e apaga templates. Mas **descarta o objeto `pricing` dos webhooks de status** e só repassa o status de aprovação de templates criados por ela. A contagem de custo tem de ser feita do nosso lado.

## 1. Preço

### 1.1 Modelo atual

- Desde **01/07/2025** a cobrança é **por mensagem entregue**, no lugar da cobrança por conversa. O preço depende da categoria e do país do destinatário (pelo código do país). Só se pagam mensagens entregues, e as que o usuário manda para a empresa são grátis. **[confirmado]** ([pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing))
- A página de preços diz "Last updated: September 30, 2026" e reflete as mudanças de **01/10/2026**. As categorias são marketing, utility, authentication, service e, desde 01/07/2026, Meta Business Agent. **[confirmado]** ([pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing))
- A Meta só muda preços em 1º de janeiro, abril, julho e outubro. O aviso vem com 1 mês de antecedência para mudança de tabela, 3 meses para adicionais e 6 meses para mudança de modelo. **[confirmado]** ([pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)) A próxima janela possível é 01/01/2027.

### 1.2 Mudanças de 01/10/2026 (as que mais nos afetam)

- **Template de utilidade dentro da janela de atendimento de 24h passou a ser cobrado.** Era grátis desde 01/07/2025. **[confirmado]** ([pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing), [non-template-messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages))
- **Mensagem de serviço** (texto livre dentro da janela) passou a ser cobrada por mensagem, com **1.000 grátis por número por mês**, sem acumular para o mês seguinte. O preço do serviço é o mesmo da utilidade e da autenticação do país. No webhook, o `pricing.type` muda de `free_customer_service` para `regular`. **[confirmado]** ([pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing), [non-template-messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages))
- Quem não cadastrou forma de pagamento até 30/09/2026 perdeu a entrega de mensagens de serviço a partir de 01/10. **[confirmado]** ([non-template-messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages))

### 1.3 Valores no Brasil

| Categoria | USD por mensagem | Fonte |
|---|---|---|
| Utilidade (faixa inicial) | **0,0068** | **[confirmado]**: a página da Meta dá "0.68 USD cent" como o preço atual de utilidade e autenticação no Brasil ([non-template-messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages)) |
| Autenticação (faixa inicial) | **0,0068** | **[confirmado]**, mesma fonte |
| Serviço (depois das 1.000 grátis) | **0,0068** | **[confirmado]**: "rates for service messages will be the same as the rates for utility and authentication messages" (mesma fonte) |
| Marketing | **0,0625** | **[não confirmado]**: o valor só aparece em agregadores ([nonito.io](https://www.nonito.io/whatsapp-business-api-pricing), [srileo.com](https://srileo.com/tools/whatsapp-api-pricing-calculator/brazil/)). A tabela oficial está em CSV/PDF linkados da [página de preços](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing#rate-cards) e no simulador de [whatsappbusiness.com](https://whatsappbusiness.com/products/platform-pricing/), que carrega os valores por JavaScript. Não consegui abrir nenhum dos dois daqui. |
| Autenticação internacional | não se aplica a nós | |

**Faixas de volume** (só utilidade e autenticação): somam as mensagens cobradas de todo o business portfolio, por país e por categoria, e zeram todo mês. **[confirmado]** ([pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing#volume-tiers)) Segundo fonte secundária, a primeira faixa de desconto de utilidade no Brasil começa em 250.001 mensagens por mês (US$ 0,0065). **[não confirmado]** ([srileo.com](https://srileo.com/tools/whatsapp-api-pricing-calculator/brazil/)) No nosso volume, a faixa inicial é a que vale.

**Cobrança em BRL:** desde 01/07/2026 dá para criar contas (WABA) faturadas em BRL. Todos os clientes elegíveis puderam fazer isso a partir de 16/07/2026. Contas em outra moeda precisam migrar até **30/06/2027**. A moeda de uma WABA não muda depois de criada. **[confirmado]** ([pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)) Não achei o valor em BRL por mensagem em fonte primária. **[não confirmado]** Ao criar a WABA, **crie direto em BRL**.

### 1.4 O que ainda é grátis

- **Janela de entrada grátis (FEP):** abre quando o usuário chega por um anúncio Click to WhatsApp (Android ou iOS) e dura até 7 dias. Nesse período tudo é grátis, menos Meta Business Agent. **[confirmado]** ([pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)) Não se aplica a nós.
- **1.000 mensagens de serviço por número por mês.** **[confirmado]** (mesma fonte) Só ajuda se o bot responder alunos com texto livre.
- **Mensagens recebidas** dos usuários. **[confirmado]**
- Utilidade dentro da janela de 24h **não é mais grátis** (ver 1.2).

## 2. Templates: categorias e aprovação

### 2.1 Categorias

- **Utilidade:** responde a uma ação ou pedido do usuário, **sem conteúdo promocional**, e é específica do usuário (pedido, conta, serviço, transação) ou essencial para ele. **[confirmado]** ([template-categorization](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization)) Nossos três avisos se encaixam como atualização de um serviço contratado ("sua anamnese", "sua ficha nova", "sua ficha vence em X dias"). **[não confirmado]**: é uma inferência a partir das definições, e quem decide é a revisão da Meta.
- **Marketing:** qualquer conteúdo promocional. Conteúdo misto (utilidade com promoção) **vira marketing**. Template ambíguo também vira marketing, como um que é só uma variável ou só uma saudação. **[confirmado]** (mesma fonte)
- **Autenticação:** só para OTP, com botão de copiar código ou one-tap, sem URL, mídia ou emoji, e com parâmetros de até 15 caracteres. **[confirmado]** (mesma fonte)

### 2.2 Reclassificação para marketing

- Desde **09/04/2025**, um template enviado como `UTILITY` que a Meta julga ser marketing é **aprovado como `MARKETING`**, e não rejeitado. `allow_category_change` deixou de ser necessário. **[confirmado]** ([template-categorization](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization))
- A Meta revisa periodicamente templates já aprovados. A mudança de utilidade para marketing costuma vir com 1 dia de aviso, mas é **imediata** para empresas que já receberam advertência por uso indevido (desde 16/04/2025). O aviso chega pelo webhook `template_category_update`. **[confirmado]** (mesma fonte)
- Motivos citados: promoção, desconto, upsell, cross-sell, oferta de renovação, conteúdo genérico, e conversa que o usuário não pediu. **[confirmado]** (mesma fonte)
- Punições por mau uso: advertência; limite de taxa de utilidade por 7 dias ou mais; todos os templates de utilidade virando marketing por 7 dias (30 se reincidente); restrição do portfolio inteiro por 30 dias. **[confirmado]** (mesma fonte)
- Dá para pedir revisão da categoria no WhatsApp Manager em até 60 dias. **[confirmado]** (mesma fonte)

**Para nós:** nada de "aproveite", "conheça o plano", "indique um amigo" ou similar nos três templates. Um aviso de "ficha vencendo" que convide a renovar o plano do personal pode ser lido como oferta de renovação, que é marketing. A redação deve só informar a data.

### 2.3 Limites e variáveis

| Item | Limite | Fonte |
|---|---|---|
| Corpo | 1.024 caracteres | **[confirmado]** ([components](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/components)) |
| Cabeçalho de texto | 60 caracteres, 1 variável | **[confirmado]** (mesma fonte) |
| Rodapé | 60 caracteres | **[confirmado]** (mesma fonte) |
| Botão URL | até 2 por template, URL de até 2.000 caracteres, **1 variável no fim da URL** | **[confirmado]** (mesma fonte) |
| Máximo de variáveis no corpo | não há número publicado | **[confirmado]** que a página não dá um número |
| Templates por WABA | 250 em portfolio não verificado; até 6.000 em verificado | **[confirmado]** ([template overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview)) |
| Criação | até 100 templates por hora por WABA | **[confirmado]** (mesma fonte) |
| Arquivamento | template sem uso por 12 meses é arquivado | **[confirmado]** (mesma fonte) |

Variáveis podem ser **posicionais** (`{{1}}`, que é o padrão) ou **nomeadas** (`{{nome_aluno}}`), e toda variável precisa de um exemplo na hora de criar. **[confirmado]** ([template overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview))

### 2.4 Motivos de rejeição

Todos **[confirmado]** ([template-review](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-review)):
- Chaves malformadas, caracteres especiais (`#`, `$`, `%`) na variável, numeração fora de ordem.
- **Template que começa ou termina com variável** ("dangling parameters").
- **Variáveis demais para o tamanho do texto.** A Meta não publica uma proporção numérica, só diz "decrease the number of variable parameters or increase the message length". Qualquer regra numérica que circule por aí é **[não confirmado]**.
- Falta de exemplos, pedido de dados sensíveis (cartão completo, CPF completo), conteúdo ameaçador, spam ou golpe, e corpo e rodapé iguais a outro template já existente.

**Prazo de aprovação:** "It can take up to 24 hours", e o recurso também é decidido em até 24h. **[confirmado]** ([template-review](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-review)) A Meta não publica um tempo médio.

### 2.5 Sugestão de redação (a validar na aprovação)

```
Olá, {{nome_aluno}}! {{nome_personal}} pediu que você preencha sua anamnese antes do próximo treino. Leva poucos minutos e o link é pessoal.
[Botão URL: "Preencher anamnese" -> https://personallife.com.br/a/{{1}}]
```

Texto fixo no começo e no fim, duas variáveis curtas no corpo e o link como variável do botão. O botão mantém o domínio fixo à vista e respeita a regra de 1 variável no fim da URL. Formato **[não confirmado]**: é uma recomendação, não uma garantia de aprovação.

## 3. Limites de envio e qualidade

- O limite conta **destinatários únicos fora da janela de atendimento numa janela móvel de 24h**. É **calculado no nível do business portfolio** e dividido por todos os números do portfolio. **[confirmado]** ([messaging-limits](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits), atualizada em 21/05/2026)
- Faixas: **250** (padrão) → **2.000** → **10.000** → **100.000** → **ilimitado**. **[confirmado]** (mesma fonte)
- **Para chegar a 2.000**, basta cumprir um destes: verificar a empresa (Business Verification), ser verificada pelo parceiro, ou entregar 2.000 mensagens fora da janela para números únicos em 30 dias com templates de alta qualidade. **[confirmado]** (mesma fonte)
- **Depois de 2.000** a subida é automática, um degrau por vez, em até 6h. A condição é ter qualidade alta e ter usado pelo menos metade do limite atual nos últimos 7 dias. **[confirmado]** (mesma fonte)
- Para consultar: campo `whatsapp_business_manager_messaging_limit` do phone number (`messaging_limit_tier` está obsoleto). Mudanças chegam pelos webhooks `business_capability_update` e `account_alerts`. **[confirmado]** (mesma fonte)
- **Qualidade do template:** GREEN, YELLOW, RED ou UNKNOWN, com base em feedback negativo dos usuários e baixa taxa de leitura. Um template de qualidade baixa pode ser pausado ou desativado. **[confirmado]** ([template-quality](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-quality)) A **qualidade do número** está detalhada só num artigo da central de ajuda ([facebook.com/business/help/896873687365001](https://www.facebook.com/business/help/896873687365001)), que não li. A relação entre a qualidade do número e o limite de envio é **[não confirmado]** além do que diz a página de limites ("high-quality messages").

**Para nós:** com um número só, alunos de todos os tenants contam no mesmo limite. Sem verificação da empresa ficamos em 250 destinatários por dia, o que não aguenta nem o lançamento. **Fazer a Business Verification antes de entrar no ar.** E um tenant cujos alunos bloqueiam ou denunciam as mensagens derruba a qualidade de todos os outros.

## 4. Evolution API v2.3.7 (`WHATSAPP-BUSINESS`)

Código lido na tag `2.3.7` (commit `cd800f2`, de 05/12/2025) de [github.com/EvolutionAPI/evolution-api](https://github.com/EvolutionAPI/evolution-api/tree/2.3.7). Tudo nesta seção é **[confirmado]** no código, salvo onde está marcado.

### 4.1 Envio

- `POST /message/sendTemplate/{instance}` recebe `{ number, name, language, components, webhookUrl? }`. Só `name` e `language` são obrigatórios ([message.schema.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/validate/message.schema.ts)). O serviço monta `{ type: 'template', template: { name, language: { code }, components } }` e manda para `/{phone_number_id}/messages`. O `components` vai como veio, sem validação, no formato da Graph API ([whatsapp.business.service.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/meta/whatsapp.business.service.ts), `templateMessage` e `sendMessageWithTyping`).
- A Evolution **não verifica** se a janela de 24h está aberta nem se o template está `APPROVED`. Os erros voltam da Graph API.
- Versão padrão da Graph API: `WA_BUSINESS_VERSION` vale `v18.0` no código e `v20.0` no `.env.example` ([env.config.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/config/env.config.ts)). Convém configurar uma versão atual; a doc da Meta já usa `v27.0` nos exemplos. Se v18 ou v20 ainda funcionam é **[não confirmado]**.

### 4.2 Cadastro de templates (`/template/*`)

([template.router.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/routes/template.router.ts), [template.service.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/services/template.service.ts))

| Rota | O que faz |
|---|---|
| `POST /template/create/{instance}` | `POST /{waba_id}/message_templates` com `name, category, allow_category_change, language, components`. Guarda `templateId` e `webhookUrl` no banco da Evolution. |
| `POST /template/edit/{instance}` | `POST /{template_id}` com `category`, `components`, `allow_category_change` e `time_to_live` |
| `DELETE /template/delete/{instance}` | `DELETE /{waba_id}/message_templates?name=&hsm_id=` |
| `GET /template/find/{instance}` | `GET /{waba_id}/message_templates`, **sem paginação** (só a primeira página que a Graph API devolve) |

### 4.3 Webhooks

O receptor fica em `POST /webhook/meta` e a verificação usa `WA_BUSINESS_TOKEN_WEBHOOK` ([meta.router.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/meta/meta.router.ts), [meta.controller.ts](https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/meta/meta.controller.ts)).

- **Status de mensagem** (`sent`, `delivered`, `read`, `failed`): vira o evento `MESSAGES_UPDATE` com `status` em maiúsculas. Também vai por POST para o `webhookUrl` passado no envio. **Só o `status` é repassado.** Os objetos `pricing` (`billable`, `pricing_model`, `type`, `category`) e `errors` são descartados. Status de uma mensagem que não está no banco da Evolution é ignorado.
- **`message_template_status_update`** (aprovado, rejeitado, pausado): é repassado só ao `webhookUrl` do template, e só se o template foi **criado pela Evolution**. Templates criados no WhatsApp Manager ficam sem aviso.
- **`template_category_update` e `account_update`** (faixa de volume, restrições), além de `business_capability_update` e `account_alerts`, **não são tratados**. O código lê `entry.changes[0].value.metadata.phone_number_id`, que não existe nesses eventos, então eles quebram dentro de um callback assíncrono e somem. **[não confirmado]**: é uma leitura do código, não testei.
- Não achei validação da assinatura `X-Hub-Signature-256` no receptor (grep no repositório sem resultado).

**Consequência:** para medir o custo de verdade e saber de reclassificação, temos de assinar esses webhooks no nosso backend (direto no app da Meta) ou ler a [pricing analytics](https://developers.facebook.com/documentation/business-messaging/whatsapp/analytics#pricing-analytics). A Evolution não entrega esses dados.

## 5. Custo mensal por plano

Hipóteses:
- Cada mensagem é um template de **utilidade** entregue no Brasil, a **US$ 0,0068**. Desde 01/10/2026 isso vale dentro e fora da janela.
- Não há desconto de volume, porque ficamos abaixo de 250 mil mensagens por mês.
- O câmbio de **R$ 5,50/US$** é só ilustrativo **[não confirmado]**. A tabela oficial em BRL substitui essa conta quando a WABA for criada em BRL.

| Plano | Cota/mês | Utilidade (US$) | ≈ R$ | Se virar marketing (US$ 0,0625 **[não confirmado]**) |
|---|---|---|---|---|
| FREE | 100 | 0,68 | 3,74 | 6,25 |
| START | 500 | 3,40 | 18,70 | 31,25 |
| PRO | 2.000 | 13,60 | 74,80 | 125,00 |
| STUDIO | sem limite | 0,0068 × N | | 0,0625 × N |
| STUDIO com cota de 10.000 (sugestão) | 10.000 | 68,00 | 374,00 | 625,00 |

Cotas são teto, e o gasto real tende a ficar abaixo delas. Para orçamento, use o pior caso de cada tenant: cota × 0,0068. Só mensagens **entregues** são cobradas; as que falham não custam nada. **[confirmado]**

### O STUDIO precisa de cota?

**Sim.** Motivos:
1. **Custo sem teto:** o gasto é linear no volume. Um estúdio com centenas de alunos ativos (o STUDIO não tem limite de clientes, ver `docs/arquitetura-crm-personal.md` seção 1.3) e lembretes frequentes gera um gasto que o preço do plano pode não cobrir.
2. **Limite compartilhado:** o limite de destinatários únicos por 24h é do portfolio inteiro (seção 3). Um STUDIO sem freio pode esgotar a capacidade diária e atrasar as notificações dos outros tenants.
3. **Qualidade compartilhada:** feedback negativo nos envios de um tenant reduz a qualidade e pode pausar o template para todos. Templates com qualidade baixa podem ser pausados.
4. **Risco de reclassificação:** se a Meta reclassificar um template como marketing, o custo multiplica por cerca de 9, sem aviso prévio no caso de quem já foi advertido.

Sugestão: cota de uso justo no STUDIO (ex.: 10.000 por mês por tenant, ou proporcional ao número de treinadores), alerta interno em 80% da cota, e um contador de custo por tenant alimentado pelo `pricing` dos webhooks de status lidos direto da Meta.

## 6. Pendências

- Pegar a tabela oficial em BRL (CSV "BRL rates" na [página de preços](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing#rate-cards)) e confirmar o valor de marketing. Precisa de um navegador logado ou de download manual.
- Ler o artigo de qualidade do número ([896873687365001](https://www.facebook.com/business/help/896873687365001)).
- Testar se a Evolution 2.3.7 de fato quebra com `template_category_update` e `account_update` (seção 4.3).

## Fontes

Primárias (Meta):
- https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing
- https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages
- https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization
- https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview
- https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-review
- https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/components
- https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-quality
- https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits
- https://whatsappbusiness.com/products/platform-pricing/ (simulador oficial; não deu para ler os valores)

Primárias (Evolution API, tag 2.3.7):
- https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/meta/whatsapp.business.service.ts
- https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/meta/meta.controller.ts
- https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/integrations/channel/meta/meta.router.ts
- https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/routes/template.router.ts
- https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/api/services/template.service.ts
- https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/validate/message.schema.ts
- https://github.com/EvolutionAPI/evolution-api/blob/2.3.7/src/config/env.config.ts

Secundárias (só para o valor de marketing e as faixas de volume, marcados **[não confirmado]**):
- https://www.nonito.io/whatsapp-business-api-pricing
- https://srileo.com/tools/whatsapp-api-pricing-calculator/brazil/
