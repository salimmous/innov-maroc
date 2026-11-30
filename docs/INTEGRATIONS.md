# INNOV MAROC OS — Integrations & Native Outbox

All external providers report live connection health (`CONNECTED`, `CONFIGURATION_INCOMPLETE`, or `ERROR`), encrypt secrets at rest with AES-256-GCM (`CryptoService`), strip sensitive fields from projections/API responses, and never fabricate external delivery success when credentials are unset.

---

## 1. Native Automation & Transactional Outbox (`NATIVE_AUTOMATION`)
- **Adapter**: `NativeAutomationAdapter` (`NATIVE_AUTOMATION`) reports native workflow & outbox metrics in `GET /api/v1/integrations`. Legacy `N8N_AUTOMATION` accounts and `infra/n8n/` blueprints are excluded/removed.
- **Transactional Outbox (`OutboxService`)**: Default `destination = 'NATIVE_AUTOMATION'`. Scheduled dispatcher (`EVERY_30_SECONDS`) recovers stale `PROCESSING` locks >5 min, claims due rows atomically (`FOR UPDATE SKIP LOCKED`), fans out to all `17` registered `AutomationTriggerType` subscribers, or posts HMAC-signed (`X-Innov-Outbox-Signature`) webhooks to non-private/SSRF-checked external URLs.
- **Signed Inbound Webhook**: `POST /api/v1/integrations/webhooks/signed` strictly verifies `req.rawBody` HMAC-SHA256 (`INBOUND_WEBHOOK_SECRET`), checks replay timestamp windows, deduplicates `integration_events`, and logs to `AuditLog`.

---

## 2. Channel, Lead Capture, SMTP & Payment Adapters
- **Microsoft Graph (`MICROSOFT_GRAPH`)**:
  - OAuth URL signed with ephemeral runtime secret (`10`-minute TTL, single-use nonce replay cache, user ID binding); callback validates `/me` email consistency before persisting AES-256-GCM tokens.
  - Webhook GET handles `validationToken` (`text/plain`, `nosniff`); POST strictly enforces `MS_GRAPH_WEBHOOK_CLIENT_STATE` (fail-closed) and triggers real `syncMailboxDelta` persistence (`EmailThread`/`EmailMessage`) via `CommunicationsService`.
- **WhatsApp Cloud (`WHATSAPP_CLOUD`) & Meta Lead Ads (`FACEBOOK_LEAD_ADS`)**:
  - Both `POST /integrations/webhooks/whatsapp` and `POST /integrations/webhooks/facebook-leads` enforce strict `req.rawBody` `x-hub-signature-256` (`WHATSAPP_APP_SECRET || META_APP_SECRET`) fail-closed HMAC verification.
  - GET challenge endpoints use constant-time `timingSafeEqual` verification and explicit `text/plain` + `X-Content-Type-Options: nosniff`.
  - WhatsApp webhooks ingest both inbound `messages` (into `CommunicationsService`) and delivery status `statuses` receipts. Live outbound dispatch targets Meta Graph `v21.0` `/messages`.
- **Website Forms (`WEBSITE_FORMS`)**: Unifies webhook intake + transactional outbox (`eventKey: payload.submissionId`) to prevent double workflow execution and enforces signed CAPTCHA validation when configured.
- **SMTP (`EMAIL_DELIVERY`)**: Real `nodemailer` dispatch for marketing campaigns and approved workflows (`SEND_APPROVED_MESSAGE`), HTML-escaped templates, unified `GET`/`POST` unsubscribe suppression (`SuppressionEntry` + `SuppressionRecord` + `CustomerPreference`).
