# INNOV MAROC OS - Security & Compliance Audit

## 1. Secret Management & Transport Security
- **Fail-Fast Production Boot**: `CryptoService`, `AuthService`, and `JwtStrategy` throw on startup if `NODE_ENV === 'production'` and `ENCRYPTION_MASTER_KEY` or `JWT_ACCESS_SECRET` is missing, shorter than 32 characters, contains `replace-`, or matches development defaults (verified by `crypto.service.spec.ts` and `jwt.strategy.spec.ts`).
- **Strict Global `ValidationPipe` & DTOs**: `apps/api/src/main.ts` and all 4 E2E harnesses enforce `whitelist: true, forbidNonWhitelisted: true, transform: true` with class-validator DTOs across Auth (`LoginDto`, `RefreshTokenDto`, `VerifyMfaDto`, `ChangePasswordDto`), Pagination (`PaginationQueryDto`), AI Workforce (`ExecuteWorkforceActionDto`), Automations (`ToggleWorkflowDto`, `TriggerAutomationDto`), and Integrations (`EnqueueOutboxDto`, `SignedInboundWebhookDto`), rejecting extra escalated properties with HTTP `400`.
- **Docker Secret Separation**: Production `docker-compose.yml` enforces `${VAR:?...}` required secret checks with zero hardcoded password/key fallbacks; local development overrides live separately in `docker-compose.dev.yml`. No `.env` file appears in git history (`git log --all --full-history -- "**/.env*"` empty).
- **Credential Encryption**: External integration tokens and secrets are encrypted at rest with AES-256-GCM (`CryptoService`) and stripped from API list responses via explicit Prisma `select` projections and `hasStoredCredentials` booleans (`CommunicationsModule`, `IntegrationsModule`).
- **Response Log Redaction**: `EnvelopeAndAuditInterceptor` recursively redacts keys matching `/password|secret|token|key|authorization|totp|code|credential|cookie|apikey/i` up to depth `8`.
- **WebSocket CORS**: `RealtimeModule` restricts Socket.IO origins to `CORS_ORIGINS` (replacing wildcard `*`).

## 2. Authentication, RBAC & Tenant Isolation
- **Privilege Escalation Prevention**: `TeamModule` rejects non-`SUPER_ADMIN` callers creating/updating `SUPER_ADMIN`/`COMPANY_OWNER` roles or assigning permissions outside their own effective set; replaces static password defaults with `crypto.randomBytes(16).toString('base64url')`.
- **Brute Force & MFA**: `POST /api/v1/auth/login` rate-limited (`20` requests / `60s`), `setupMfa` blocked when `mfaEnabled === true` unless disabled first via TOTP verification.
- **Object-Level & Role Checks**:
  - `DocumentsModule`: enforces `doc.accessPermission` on `softDelete` and `25 MB` upload file size limit.
  - `TasksModule`: restricts `updateTaskStatus` to supervisors, assignees, or creators.
  - `ReportsModule`: fixes `MANAGER` role check, restricts `GET /reports/export?domain=finance` to `finance:read` / directors, requires `tasks:write` on alert resolution, and neutralizes CSV/Excel formula injection prefixes.
  - `AutomationsModule`: enforces `workflow.approvalRoleCode` on `approveAndResume`.
  - `PortalModule`: accepts `x-portal-token` header only (dropped `?token=` query string from `GET /portal/me`), enforces `scopesJson` across dashboard slices, document downloads, appointment requests, and support ticket routes.

## 3. Webhook Authenticity & Anti-Abuse
- **Raw Body HMAC Verification**: `apps/api/src/main.ts` enables `{ rawBody: true }`.
- **Endpoints**:
  - `POST /api/v1/integrations/webhooks/signed`: verifies `x-innov-signature` HMAC-SHA256 against `INBOUND_WEBHOOK_SECRET || WEBSITE_WEBHOOK_SECRET`.
  - `POST /api/v1/integrations/webhooks/whatsapp`: requires valid `x-hub-signature-256` with `META_APP_SECRET` (fail-closed in production).
  - `POST /api/v1/integrations/webhooks/microsoft-graph`: enforces `MS_GRAPH_WEBHOOK_CLIENT_STATE` (fail-closed in production).
- **CAPTCHA & Opt-Out**: `AcquisitionService` enforces signed CAPTCHA validation when `CAPTCHA_CHALLENGE_SECRET` is set, disables dev bypass in production, and restricts public opt-out to `MARKETING_ONLY` with sanitized output.

## 4. CNDP Law 09-08 & AI Guardrails
- `AiPolicyGuardService` scans inputs (French, Moroccan Darija, Arabic, English, Spanish) for prompt injection, redacts emails/phones/CIN/RIB before external LLM calls, detects human-impersonation claims (`violatesHumanDisclosure`), and gates financial/discount/commitment actions (`amountMad > 0`) to `PENDING_APPROVAL`.
- Privacy portability export (`Settings`) triggers authenticated JSON download with separated export vs erasure form state and `ConfirmDialog` confirmation prior to pseudonymization.

## 5. Remaining Security Risk / Operational Requirement
- Production `docker-compose.yml` intentionally fails fast if required secrets (`POSTGRES_PASSWORD`, `CORS_ORIGINS`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_MASTER_KEY`, `WEBSITE_WEBHOOK_SECRET`) are missing from environment / `.env`; deployment pipelines must inject unique secrets before startup. Controllers still using inline/flexible bodies (`createWorkflow`, CRM, Finance) should continue progressively migrating to strict `class-validator` DTO classes.
