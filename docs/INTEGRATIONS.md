# INNOV MAROC OS - Integrations & Native Outbox

All external providers expose explicit health state (`CONNECTED`, `CONFIGURATION_INCOMPLETE`, or `ERROR`) and never simulate successful external delivery when credentials are unset. Secrets are AES-256-GCM encrypted (`CryptoService`) and excluded from read projections.

## 1. Native Automation & Transactional Outbox (`NATIVE_AUTOMATION`)
- **Adapter**: `NativeAutomationAdapter` (`NATIVE_AUTOMATION`) reports native workflow and transactional outbox status in `GET /api/v1/integrations`. Legacy `N8N_AUTOMATION` adapter and `infra/n8n/` blueprints have been removed.
- **Outbox (`outbox_events`)**: Default `destination` is `'NATIVE_AUTOMATION'`. Scheduled dispatcher (`EVERY_30_SECONDS`) recovers stale `PROCESSING` locks older than 5 minutes, claims due rows atomically, and notifies registered in-process subscribers (`LEAD_CREATED` -> `AutomationsService`).
- **Optional Signed Outbound Webhook (`EXTERNAL_WEBHOOK`)**: When `destination = 'EXTERNAL_WEBHOOK'` and `OUTBOUND_WEBHOOK_BASE_URL` is configured, events post JSON signed with `X-Innov-Outbox-Signature` (`HMAC-SHA256`).
- **Signed Inbound Webhook**: `POST /api/v1/integrations/webhooks/signed` validates `x-innov-signature` (`INBOUND_WEBHOOK_SECRET || WEBSITE_WEBHOOK_SECRET`), deduplicates into `integration_events`, and logs to `AuditLog`.

## 2. Communications, Lead Capture, Email & Payments
- **Microsoft Graph (`MICROSOFT_GRAPH`)**: HMAC-signed OAuth 2.0 URL (`GET /integrations/microsoft-graph/oauth-url`), OAuth callback code exchange (`GET /integrations/microsoft-graph/callback`), encrypted token refresh (`POST /integrations/microsoft-graph/refresh/:mailboxId` + automatic pre-expiry refresh inside `CommunicationsService`), real Graph `me/sendMail` + `inbox/messages/delta` calls when connected, and `MS_GRAPH_WEBHOOK_CLIENT_STATE` webhook validation (fail-closed in production).
- **WhatsApp Cloud (`WHATSAPP_CLOUD`)**: Raw-body HMAC verification (`x-hub-signature-256` with `META_APP_SECRET`, fail-closed in production) and live HTTP dispatch via `https://graph.facebook.com/v21.0/{phoneNumberId}/messages` capturing returned `waMessageId` (marks `FAILED` and rejects if provider returns non-2xx).
- **Website Forms & Facebook Lead Ads**: Deduplicated capture into CRM Leads + Lifecycle Timeline + Transactional Outbox (`LEAD_CREATED`). Website forms enforce CAPTCHA signature validation when `CAPTCHA_CHALLENGE_SECRET` is configured.
- **SMTP Email (`EMAIL_DELIVERY`)**: Real `nodemailer` delivery for marketing campaign dispatch (`campaigns:dispatch_campaign` job handler) and approved workflow messages (`SEND_APPROVED_MESSAGE`), using per-recipient status (`SENT` / `BOUNCED`) and unsubscribe suppression enforcement.
- **Payment Provider (`PAYMENT_PROVIDER`)**: Records pending payments verified atomically by human finance roles; never auto-marks invoices `PAID`.
