# INNOV MAROC Business OS - External Integrations & Multi-Channel Architecture

## Honest Connection State Policy
All 6 adapters in `apps/api/src/modules/integrations/integrations.module.ts` report live state (`CONNECTED`, `DISCONNECTED`, `AUTHENTICATION_REQUIRED`, `SYNCHRONIZATION_ERROR`, `CONFIGURATION_INCOMPLETE`). Outbound messages are never marked `SENT` unless external provider credentials are active and confirmed.

## 1. Multi-Mailbox Microsoft Outlook (`MICROSOFT_GRAPH`)
- **Supported Mailbox Types**: `COMPANY`, `SHARED` (`contact@innov-maroc.com`, `formations@innov-maroc.com`), and `EMPLOYEE` mailboxes (`email_accounts`).
- **Capabilities**: OAuth 2.0 URL generation (`GET /api/v1/integrations/microsoft-graph/oauth-url`), AES-256-GCM encrypted token vault, delta synchronization (`POST /api/v1/communications/outlook/mailboxes/:id/sync-delta`), Graph subscription webhook with `validationToken` handshake (`POST /api/v1/integrations/webhooks/microsoft-graph`), folder routing (`INBOX`, `SENT`, `DRAFTS`, `ARCHIVE`), thread preservation (`graphConversationId`), compose/reply/forward, and approval-gated AI drafts.
- **Required Env Vars**: `MS_GRAPH_CLIENT_ID`, `MS_GRAPH_CLIENT_SECRET`, `MS_GRAPH_TENANT_ID`, `MS_GRAPH_REDIRECT_URI`.

## 2. Official Multi-Number WhatsApp Business Cloud API (`WHATSAPP_CLOUD`)
- **Supported Accounts**: Multiple authorized WABA phone numbers (`+212 660 034 951` and secondary department numbers in `whatsapp_accounts`).
- **Capabilities**: Live Graph v21.0 probe, webhook verification & status receipt ingestion (`GET/POST /api/v1/integrations/webhooks/whatsapp` updating `SENT -> DELIVERED -> READ`), HSM template registry (`whatsapp_templates`), 24-hour customer service window enforcement, FR/AR/Darija/EN AI context drafts, internal notes, and human takeover (`human_takeover = true` stops automated sequences).
- **Required Env Vars**: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.

## 3. Website Forms (`innov-maroc.com` & `WEBSITE_WEBHOOK`)
- **Form A (`Restez informe` / `#form-newsletter`)**: `POST /api/v1/lifecycle/forms/restez-informe` & `POST /api/v1/integrations/website/newsletter` (preserves all 82 checkbox options, server-side CAPTCHA/honeypot, CNDP `ConsentRecord`, separate from sales leads).
- **Form B (`Prendre Rendez-vous` / `#form-rdv`)**: `POST /api/v1/lifecycle/forms/prendre-rdv` & `POST /api/v1/integrations/website/rdv` (store-first `AcquisitionEvent`, AI service classification, `AppointmentRequest` in `PENDING_REVIEW`).
- **HMAC Webhook**: `POST /api/v1/integrations/webhooks/website` (`WEBSITE_WEBHOOK_SECRET`, constant-time `timingSafeEqual`).

## 4. Meta Lead Ads, SMTP Delivery & Payment Gateway
- **Meta Lead Ads (`FACEBOOK_LEAD_ADS`)**: `META_APP_ID`, `META_PAGE_ACCESS_TOKEN`, `META_WEBHOOK_VERIFY_TOKEN`.
- **SMTP (`EMAIL_DELIVERY`)**: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (verified via `nodemailer.verify()`).
- **Payment Gateway (`PAYMENT_PROVIDER`)**: `PAYMENT_PROVIDER_API_KEY`, `PAYMENT_PROVIDER_WEBHOOK_SECRET` (creates `PENDING_VERIFICATION` records; never auto-marks invoices `PAID`).

---

## Transactional Outbox, Native Orchestration & Webhook Hardening (Updated 2026-11-30)

> Authoritative documentation moved to [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) and [docs/NATIVE_AUTOMATION_ENGINE.md](docs/NATIVE_AUTOMATION_ENGINE.md).

### 1. Transactional Outbox (`outbox_events`)
- **Authoritative Storage**: PostgreSQL remains the sole authoritative CRM/ERP database. Automation events are written atomically to `outbox_events` with a unique `idempotency_key` and default `destination = 'NATIVE_AUTOMATION'`.
- **Dispatcher & DLQ**: `OutboxService` dispatches `PENDING`/`FAILED` events natively to registered in-process subscribers (`registerSubscriber`), supports optional signed webhooks (`EXTERNAL_WEBHOOK` via `OUTBOUND_WEBHOOK_BASE_URL`), applies exponential retry backoff up to `max_retries`, transitions exhausted records to `DEAD_LETTER`, and supports manual replay via `POST /api/v1/integrations/outbox/:id/replay`.

### 2. Native Workflow Engine Adapter (`NATIVE_AUTOMATION`)
- **Adapter Health**: Monitored via `GET /api/v1/integrations` alongside Microsoft Graph, WhatsApp Cloud, Meta Lead Ads, Website Webhook, SMTP, and Payment Gateway. External workflow dependencies (`n8n`) have been completely removed.
- **Inbound Signed Callback**: `POST /api/v1/integrations/webhooks/signed` enforces timing-safe HMAC-SHA256 `x-innov-signature` verification (`INBOUND_WEBHOOK_SECRET || WEBSITE_WEBHOOK_SECRET`), idempotent deduplication in `integration_events`, and `AuditLog` persistence.

### 3. Webhook Security Hardening
- **WhatsApp Cloud (`POST /api/v1/integrations/webhooks/whatsapp`)**: Enforces `x-hub-signature-256` HMAC-SHA256 verification when `META_APP_SECRET` is configured.
- **Microsoft Graph (`POST /api/v1/integrations/webhooks/microsoft-graph`)**: Validates `clientState` against `MS_GRAPH_WEBHOOK_CLIENT_STATE` when configured.
