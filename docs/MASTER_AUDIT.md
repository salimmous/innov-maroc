# INNOV MAROC OS - Master Audit

## 1. Executive Summary
- **Baseline Pre-Fix Audit**: Score `44/100` (`BLOCKED`) across critical security, AI safety, automation durability, data integrity, and frontend wiring gaps.
- **Current Verified State (Post-Remediation)**: Architecture unified natively around NestJS 11, Prisma 6 (`111` models / `112` tables), PostgreSQL 16 (`6` applied migrations), Redis/BullMQ with PostgreSQL fallback, and Next.js 15.2 (`24/24` routes compiled).
- **Non-Negotiable Constraint Enforced**: Zero `n8n` dependency. `infra/n8n/` deleted, `N8nAutomationAdapter` converted to `NativeAutomationAdapter` (`NATIVE_AUTOMATION`), `OutboxService` runs native in-process pub/sub + durable retries (`EXTERNAL_WEBHOOK` remains optional), and `/integrations/webhooks/n8n` replaced with `/integrations/webhooks/signed`.

## 2. Classification Matrix (Current Verification)

### Implemented and Verified
- **Auth, RBAC & MFA**: JWT access/refresh rotation, RFC 6238 TOTP setup/enable/disable, MFA already-enabled guard, brute-force `@Throttle` on login (`20/60s`), `TeamModule` privilege-escalation block, production fail-fast guards rejecting dev secret fallbacks.
- **Native Automation Engine & Outbox**: In-process subscriber bus (`LEAD_CREATED` -> `AutomationsService`), durable `DELAY` pause/resume via `automations-delayed` queue, atomic `AutomationEvent` lock acquisition, step idempotency keys across retries/resume, `AND`/`OR` condition modes, `approvalRoleCode` enforcement, `pause`/`resume`/`validate`/`metrics` endpoints, and visual multi-stage editor UI.
- **AI Workforce & Unified Gateway**: `AiOrchestratorService` and `AiWorkforceService` unified through `AiPolicyGuardService`, `AiModelGatewayService` (Gemini, RelayRouter/OpenAI compatible, deterministic fallback), `CustomerMemoryService` isolation, Unicode catalog search (`description` field fix), CNDP PII redaction (email, phone, CIN, RIB), and 5-language evals (`FR`, `DARIJA`, `AR`, `EN`, `ES`).
- **Transactional Business Integrity**: Finance atomic payment/verify/credit/cancellation guards, overpayment cap against remaining invoice balance, Training `$transaction` capacity/waitlist + room/trainer overlap prevention + certificate PDF & public verify endpoint, CRM transactional lead-conversion registration, and Customer Portal token-header isolation with per-scope enforcement and document download.
- **Database Schema & Backup Safety**: Additive migration `20261130001819_additive_indexes_and_native_outbox` applied on `innov_maroc_os` and `innov_maroc_os_test`; atomic `scripts/backup-postgres.sh` using `PGDATABASE`, `gzip -t`, and temp file rename.
- **Frontend Safety & Wiring**: Single-flight 401 token refresh lock, live Outlook/WhatsApp inbox compose, corrected KPI/CRM/Calendar field bindings, date-filtered report/finance exports, and `ConfirmDialog` confirmations on destructive mutations.

### Implemented but Dependent on External Runtime Services / Credentials
- **Live LLM Calls (`GEMINI_API_KEY`, `RELAYROUTER_API_KEY`, `OPENAI_API_KEY`)**: Code path verified (`AiModelGatewayService`), local runs execute `DETERMINISTIC_POLICY_FALLBACK` while API keys remain unset.
- **External Integrations (`SMTP_*`, `MS_GRAPH_*`, `WHATSAPP_*`, `META_*`, `PAYMENT_PROVIDER_*`)**: Campaign SMTP handler and webhook signature validators are active in code; live external transmission awaits production credentials.
- **Redis BullMQ Mode (`REDIS_ENABLED`)**: Worker lifecycle and per-worker dedicated `IORedis` connections are implemented in `JobsService`; local tests run against PostgreSQL durable fallback while Redis `:6379` is offline.

### Present External Gaps / Not Verified Locally
- `docker` CLI unavailable in the macOS workspace shell (`docker compose config -q` could not execute locally).
- Headless browser Playwright/Chromium interactive E2E run across Next.js routes not configured/executed (verified via Vitest + `next build` + backend Supertest E2E suite).
