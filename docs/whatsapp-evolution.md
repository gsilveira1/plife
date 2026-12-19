# WhatsApp with the Evolution API

This document describes the module `apps/api/src/whatsapp`. It replaced the BotCenter integration on 2026-12-19. The product decisions are in the map [#1](https://github.com/gsilveira1/plife/issues/1). The architecture decision is in [#9](https://github.com/gsilveira1/plife/issues/9).

## 1. Scope

A tenant with the WhatsApp feature connects its own number and sends messages to its clients. The API calls the Evolution API v2.3.7 directly.

These items are later slices of the map. This module does not have them:

- The platform number on the Meta Cloud API, and the monthly quota.
- The send queue in the worker, the message history, and the delivery receipts.
- The consent of the client, and the words SAIR and VOLTAR.
- The message templates and the automatic notifications.
- The notice `OWN_NUMBER_DOWN` (`docs/avisos-implementation-plan.md`, part B).

The bot of BotCenter does not exist now. The BotCenter engine ran it, and a tenant number has no menu ([#16](https://github.com/gsilveira1/plife/issues/16)).

## 2. Routes

| Route                                       | Access                                              | Function                                                                                      |
| ------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `GET /v1/whatsapp/status`                   | `tenant:read`                                       | The entitlement and the stored status of the number.                                          |
| `POST /v1/whatsapp/instance/connect`        | `tenant:manage`                                     | Starts a pairing: `{ method: 'qrcode' }` or `{ method: 'pairing_code', phone }`.              |
| `GET /v1/whatsapp/instance/connection`      | `tenant:manage`                                     | The live status and the current code. The web page reads it every 3 seconds during a pairing. |
| `POST /v1/clients/:id/whatsapp/messages`    | `client:write`                                      | Sends one message to a client.                                                                |
| `GET`, `PUT /v1/admin/whatsapp/config`      | `platform:config:manage`                            | The plans that include WhatsApp, and the price.                                               |
| `GET`, `PUT /v1/admin/tenants/:id/whatsapp` | `platform:tenants:read` / `platform:tenants:manage` | The override of one tenant.                                                                   |
| `POST /v1/webhooks/evolution`               | `@Public()` and the header `X-Webhook-Secret`       | The connection events of the Evolution API.                                                   |

Errors: `WHATSAPP_FEATURE_DISABLED` (403), `WHATSAPP_INSTANCE_NOT_READY` (409), `WHATSAPP_CLIENT_PHONE_INVALID` (422), `WHATSAPP_RECIPIENT_BLOCKED` (422, with `reason`), and `WHATSAPP_UNAVAILABLE` (503).

## 3. Data

The table `whatsapp_senders` has one row for each tenant, with row level security. The token of the instance is encrypted with the tenant data key. The instance name is a random UUID, so the Evolution API never gets the name or the id of the tenant.

The webhook has no tenant context. The SQL function `resolve_whatsapp_instance` maps the instance name to the tenant id.

## 4. Rules

1. The API reads the live state before each send. `sendText` of the Evolution API does not answer when the number is not connected.
2. A new pairing deletes the old instance and makes a new one. The server ignores a change from QR code to pairing code in an instance that already waits.
3. A paired number in `connecting` stays as it is for 10 minutes, because the server connects it again by itself. After that time, the trainer can pair again.
4. A webhook can be late, lost, or out of order. Only `close` changes the status directly. The other events start a read of the live state.
5. A webhook `close` is final: the trainer must pair again. The status is `banned` for the code 403, and `disconnected` for the other codes.
6. The instance sends only the event `CONNECTION_UPDATE`. The API gets no message content.
7. The recipient must be a client of the tenant, `ACTIVE`, and not `OVERDUE`. This rule also applies to the field `phone` of the request.

WARNING: the webhook body holds the token of the instance. Do not write the body to a log.

## 5. Known limits

- The send is synchronous. If the Evolution API sends the message and the answer is lost, a new try sends the message again. The send queue of the map removes this limit.
- If the webhook `open` is lost and nobody opens the page while the number is online, the API does not know that the number is paired. A new pairing request during a reconnection then ends that session.
- A change of plan blocks the sends, but it does not disconnect the number.

## 6. Local use

1. Set `EVOLUTION_API_KEY`, `EVOLUTION_WEBHOOK_SECRET`, and `EVOLUTION_DB_PASSWORD` in `infra/compose/.env`.
2. Run `infra/scripts/dev.sh up --profile whatsapp`.
3. Open `/app/account/whatsapp` as a trainer of a `PRO` tenant, and read the QR code with a test number.

CAUTION: do not use the number of a real trainer for tests. WhatsApp can block a number that uses an unofficial client.

The production steps are in `infra/fly/README.md`, section 10.
