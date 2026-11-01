# API Contracts: BotCenter Webhooks & Callbacks (`docs/api-contracts.md`)

## 1. Headers (Incoming from BotCenter)
| Header | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `Webhook-Id` | `UUID` | Yes | Unique delivery event/call ID (stays identical across retries for idempotency). |
| `Webhook-Timestamp` | `string` | Yes | Unix epoch timestamp in seconds (`^\d{1,15}$`). Must be within ±300s of server clock. |
| `Webhook-Signature` | `string` | Yes | Space- or comma-separated `v1=<64-char-hex>` HMAC-SHA256 digests of `"${timestamp}.${rawBody}"`. |

## 2. Endpoints

### 2.1 `POST /webhooks/botcenter` (Alias: `POST /v1/webhooks/botcenter`)
- **Authentication**: `@Public()` + HMAC-SHA256 with `BOTCENTER_WEBHOOK_SECRET`
- **Request Body**: `BotCenterWebhookEvent` (discriminated union on `type`):
  - `message.received`: `{ id, type, created_at, data: { instance_id, external_ref, message_id, from, type, text?, button_id?, list_row_id?, media?, conversation_id? } }`
  - `message.status`: `{ id, type, created_at, data: { instance_id, external_ref, message_id, status, failure_reason } }`
  - `conversation.transitioned`: `{ id, type, created_at, data: { instance_id, external_ref, conversation_id, contact, bot_id, bot_version, from_state, to_state, trigger, handoff } }`
  - `instance.status`: `{ id, type, created_at, data: { instance_id, external_ref, status, previous_status?, phone_masked } }`
- **Response (`200 OK`)**: `BotCenterWebhookAckResponse`
  ```json
  {
    "received": true,
    "eventId": "01928f3e-8a3b-7c4d-9e5f-0123456789ab",
    "type": "conversation.transitioned",
    "deduplicated": false,
    "handoff": true
  }
  ```

### 2.2 `POST /webhooks/botcenter/workout-request` & `POST /webhooks/botcenter/schedule-evaluation`
- **Authentication**: `@Public()` + HMAC-SHA256 with `BOTCENTER_BOT_SIGNING_SECRET`
- **Request Body**: `BotCenterBotCallbackRequest`
  ```json
  {
    "conversation_id": "01928f3e-8a3b-7c4d-9e5f-0123456789ab",
    "instance_id": "01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7",
    "external_ref": "trainer_123",
    "contact": "5511999998888",
    "bot_id": "personallife",
    "bot_version": 2,
    "state": "consultar_treino",
    "variables": {
      "intencao": "ver_treino"
    }
  }
  ```
- **Response (`200 OK`)**: `BotCenterBotCallbackAckResponse`
  ```json
  {
    "received": true,
    "action": "workout-request",
    "conversationId": "01928f3e-8a3b-7c4d-9e5f-0123456789ab",
    "deduplicated": false
  }
  ```
