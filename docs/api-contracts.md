# API Contracts — BotCenter WhatsApp Paid Feature & Webhook Integration

## 1. Domain Enums & Error Codes (`@personallife/contracts`)

### `DEFAULT_WHATSAPP_BY_PLAN` (`packages/contracts/src/enums.ts`)
```ts
export const DEFAULT_WHATSAPP_BY_PLAN: Record<Plan, boolean> = {
  FREE: false,
  START: false,
  PRO: true,
  STUDIO: true,
};
```

### `ErrorCode` Additions (`packages/contracts/src/common.ts`)
- `WHATSAPP_FEATURE_DISABLED` (`403 Forbidden`): Tenant does not have WhatsApp enabled by plan or explicit override.
- `WHATSAPP_INSTANCE_NOT_READY` (`409 Conflict`): Tenant has not provisioned or connected a BotCenter WhatsApp instance yet.
- `WHATSAPP_CLIENT_PHONE_INVALID` (`422 Unprocessable Entity`): Target client has no valid E.164 phone number and no valid phone override was supplied.
- `WHATSAPP_UNAVAILABLE` (`503 Service Unavailable`): `BOTCENTER_BASE_URL` / `BOTCENTER_API_KEY` is not configured or BotCenter upstream returned an error.

---

## 2. Platform & Per-Tenant Governance Contracts

### `GET /v1/admin/whatsapp/config` & `PUT /v1/admin/whatsapp/config`
- **Permission**: `platform:config:manage`
- **Response (`WhatsappPlatformConfig`)**:
  ```json
  {
    "whatsappByPlan": { "FREE": false, "START": false, "PRO": true, "STUDIO": true },
    "whatsappPriceCents": 4990
  }
  ```
- **Request (`UpdateWhatsappPlatformConfigRequest`)**:
  ```json
  {
    "whatsappByPlan": { "FREE": false, "START": false, "PRO": true, "STUDIO": true },
    "whatsappPriceCents": 4990
  }
  ```
- Also supported via optional `whatsappByPlan` and `whatsappPriceCents` fields on `GET /v1/admin/config` (`PlatformConfig`) and `PUT /v1/admin/config` (`UpdatePlatformConfigRequest`).

### `GET /v1/admin/tenants/:id/whatsapp` & `PUT /v1/admin/tenants/:id/whatsapp`
- **Permissions**: `platform:tenants:read` (`GET`), `platform:tenants:manage` (`PUT`)
- **Request (`UpdateTenantWhatsappRequest`)**:
  ```json
  {
    "enabled": true,
    "reason": "Assinatura do add-on WhatsApp BotCenter ativada"
  }
  ```
  (`enabled: null` resets the tenant to follow the plan default `whatsappByPlan[tenant.plan]`).
- **Response (`AdminTenantWhatsappConfig`)**:
  ```json
  {
    "tenantId": "01928f3e-8a3b-7c4d-9e5f-0123456789ab",
    "plan": "START",
    "planIncluded": false,
    "override": true,
    "enabled": true,
    "instanceId": "01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7",
    "externalRef": "tenant_01928f3e-8a3b-7c4d-9e5f-0123456789ab",
    "instanceStatus": "connected",
    "phoneMasked": "5511*****4321",
    "botPublished": true,
    "updatedAt": "2026-11-02T14:00:00.000Z"
  }
  ```
- **Audit Action**: `admin.tenant.whatsapp`

### `GET /v1/platform/plans` (`PlatformPlanCatalog`)
- **Permission**: `tenant:read`
- Includes optional additive fields:
  - `plans[].whatsappIncluded: boolean`
  - `whatsappPriceCents: number | null`
  - `tenantWhatsappEnabled: boolean`

---

## 3. Tenant WhatsApp Instance, Bot & Outbound Messaging Contracts

### `GET /v1/whatsapp/status`
- **Permission**: `tenant:read`
- **Response (`TenantWhatsappStatus`)**:
  ```json
  {
    "enabled": true,
    "plan": "PRO",
    "planIncluded": true,
    "override": null,
    "priceCents": 4990,
    "botcenterConfigured": true,
    "instanceId": "01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7",
    "externalRef": "tenant_01928f3e-8a3b-7c4d-9e5f-0123456789ab",
    "instanceStatus": "connected",
    "phoneMasked": "5511*****4321",
    "botPublished": true,
    "rateLimitPerMinute": 20
  }
  ```

### `POST /v1/whatsapp/instance/connect`
- **Permission**: `tenant:manage`
- **Entitlement Guard**: Requires effective `whatsappEnabled === true` (`403 WHATSAPP_FEATURE_DISABLED` otherwise).
- **Request (`ConnectWhatsappInstanceRequest`)**:
  ```json
  {
    "method": "qrcode",
    "phone": "5511987654321"
  }
  ```
- **Response (`ConnectWhatsappInstanceResponse`)**:
  ```json
  {
    "instanceId": "01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7",
    "status": "connecting",
    "eventsUrl": "http://localhost:13000/v1/instances/01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7/events",
    "pairingCode": null
  }
  ```

### `POST /v1/whatsapp/bot/publish`
- **Permission**: `tenant:manage`
- **Guards**: Requires `whatsappEnabled === true` (`403 WHATSAPP_FEATURE_DISABLED`) and a provisioned `instanceId` (`409 WHATSAPP_INSTANCE_NOT_READY`).
- **Response (`PublishWhatsappBotResponse`)**:
  ```json
  {
    "botId": "personallife-assistant",
    "instanceId": "01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7",
    "published": true
  }
  ```

### `POST /v1/clients/:id/whatsapp/messages`
- **Permission**: `client:write`
- **Guards**: Requires `whatsappEnabled === true` (`403 WHATSAPP_FEATURE_DISABLED`), a provisioned `instanceId` (`409 WHATSAPP_INSTANCE_NOT_READY`), and a client belonging to the current tenant (`404 NOT_FOUND`).
- **Request (`SendClientWhatsappMessageRequest`)**:
  ```json
  {
    "kind": "MAGIC_LINK",
    "text": "Olá Ana! Acesse sua ficha de treino pelo link: https://app.personallife.com.br/l/token",
    "phone": "5511987654321",
    "url": "https://app.personallife.com.br/l/token"
  }
  ```
- **Response (`SendClientWhatsappMessageResponse`, `201 Created`)**:
  ```json
  {
    "messageId": "01928f3e-8a3b-7c4d-9e5f-0123456789ab",
    "status": "queued",
    "to": "5511987654321",
    "clientId": "01928f3e-8a3b-7c4d-9e5f-0123456789ab",
    "kind": "MAGIC_LINK",
    "text": "Olá Ana! Acesse sua ficha de treino pelo link: https://app.personallife.com.br/l/token"
  }
  ```

---

## 4. BotCenter Webhook & Callback Contracts (`@Public()` + HMAC-SHA256)

- **`POST /webhooks/botcenter` & `POST /v1/webhooks/botcenter`**:
  - Headers: `Webhook-Signature` (`v1=<hex>`), `Webhook-Timestamp` (unix seconds, 300s window), `Webhook-Id` (UUID).
  - Request: `BotCenterWebhookEvent` (`message.received`, `message.status`, `conversation.transitioned`, `instance.status`).
  - Response: `BotCenterWebhookAckResponse` (`{ received: true, eventId, type, deduplicated, handoff? }`).
- **`POST /webhooks/botcenter/:action` & `POST /v1/webhooks/botcenter/:action`** (`workout-request`, `schedule-evaluation`):
  - Request: `BotCenterBotCallbackRequest`.
  - Response: `BotCenterBotCallbackAckResponse` (`{ received: true, action, conversationId, deduplicated }`).
