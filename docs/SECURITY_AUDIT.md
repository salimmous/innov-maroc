# INNOV MAROC OS — Security & Compliance Audit

- **Scope**: Auth/JWT/MFA, RBAC/SoD, Portal tenant isolation, DTO validation, Webhooks/OAuth, Uploads/Sanitization, Backups, Secret management, CNDP Law 09-08.
- **Compliance Disclaimer**: Completing technical controls below strengthens technical data-protection posture aligned with Moroccan **Law 09-08** (CNDP), **not** formal legal certification without independent DPO/CNDP filing and legal counsel review.

---

## 1. Verified Authentication, Session & Transport Security
- **Global Guards (`apps/api/src/app.module.ts`)**: `ThrottlerGuard`, `JwtAuthGuard`, and `PermissionsGuard` applied globally via `APP_GUARD`.
- **Token Revocation & Live DB Validation (`apps/api/src/modules/auth/jwt.strategy.ts`, `auth.service.ts`)**:
  - `User.tokenVersion` and `User.passwordChangedAt` claims verified against live PostgreSQL user records on every authenticated request; `POST /auth/password/change` increments `tokenVersion` and revokes active `RefreshToken`s (immediately returning `401` for prior access JWTs, verified in E2E).
  - Per-account lockout on repeated failed logins + `bcrypt` cost 12 + single-use SHA-256 rotated refresh tokens.
  - RFC 6238 TOTP 2FA with `mfaLastUsedStep` monotonic replay protection on `login()` authentication challenges (`enableMfa`/`disableMfa` keep active authenticated session valid).
- **Encryption & Fail-Closed Production Secrets (`apps/api/src/common/crypto/crypto.service.ts`)**:
  - AES-256-GCM encryption + constant-time `timingSafeEqual` comparisons (`safeCompare`).
  - Fails fast in `NODE_ENV=production` when `ENCRYPTION_MASTER_KEY` or `JWT_ACCESS_SECRET` uses defaults/placeholders or insufficient length.
- **Edge & Headers (`apps/api/src/main.ts`, `apps/web/next.config.ts`)**:
  - Express `trust proxy = 1`, `helmet()`, `rawBody: true`, strict global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`, Swagger disabled in production unless `ENABLE_SWAGGER=true`, and response envelope + audit log recursive secret/PII redaction (`http-envelope.ts`).
  - Next.js `headers()` configures `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`.

---

## 2. RBAC, SoD & Multi-Tenant / Channel Isolation
- **Domain RBAC across AI Workforce (`apps/api/src/modules/ai/ai-policy-guard.service.ts`)**: Enforces module-specific permissions per agent & action (`finance-agent` -> `['finance:read']`, `sales-conversion-agent` -> `['crm:read']` or `['finance:read']` for `draft_quotation`, `customer-experience-agent` -> `['communications:read']`, `customer-success-agent` -> `['support:read']`, `operations-agent` -> `['tasks:read', 'hr:read']`, `training-advisor-agent` -> `['training:read']`, `ceo-intelligence-agent` -> `['reports:read']`). Verified `403` enforcement in `enterprise-hardening.e2e-spec.ts`.
- **Team & Approval Separation (`team.module.ts`)**: Blocks `ADMINISTRATOR` escalation/modification of privileged roles, prevents self-approval in `decideInternalApproval`, enforces password complexity on staff provisioning.
- **Portal Token Security (`portal.module.ts`, `apps/web/src/app/portal/page.tsx`)**:
  - Raw `im_portal_*` tokens SHA-256 hashed in DB, delivered via `#token=` URL fragment (`portalPath: /portal#token=...`), extracted client-side and scrubbed via `window.history.replaceState`, and transmitted exclusively via `x-portal-token` header.
  - `hasPortalScope` denies-by-default when `scopesJson` is empty (`[]`); internal notes and restricted documents excluded.
- **Socket.IO Isolation (`realtime.module.ts`)**: Authenticates JWT + live `User` (`isActive`, `deletedAt`, `tokenVersion`, `passwordChangedAt`), binds sockets to `user:<id>`, `role:<code>`, and `perm:<code>` rooms instead of org-wide broadcasts.

---

## 3. Webhooks, OAuth, Input Validation, Uploads & Law 09-08 Privacy
- **Fail-Closed Webhooks & OAuth (`integrations.module.ts`)**:
  - Strictly verifies `req.rawBody` HMAC-SHA256 for `webhooks/signed` (`INBOUND_WEBHOOK_SECRET`), `webhooks/website`, `webhooks/whatsapp`, and `webhooks/facebook-leads` (`WHATSAPP_APP_SECRET || META_APP_SECRET`) — verified `401` on invalid/missing signatures in E2E.
  - Validates Microsoft Graph webhook `clientState`; OAuth state uses ephemeral HMAC secret, 10-minute TTL, single-use nonce cache, user binding, and `/me` email verification.
- **Uploads, HTML & CSV Formula Safety (`documents.module.ts`, `communications.module.ts`, `crm.service.ts`, `reports.module.ts`)**:
  - Upload enforces magic-byte header validation, `15 MB` limit matching DTO validation, `X-Content-Type-Options: nosniff`, and UUID filename mapping.
  - Communications sanitizes HTML with strict tag allowlist; CRM (`exportLeadsCsv`) and Reports (`exportReport`) escape spreadsheet formula prefixes (`=`, `+`, `-`, `@`, tab, CR).
- **CNDP Law 09-08 Privacy, Opt-Out & Encrypted Backups (`settings.module.ts`, `identity.service.ts`, `scripts/backup-postgres.sh`)**:
  - Subject portability export rejects unresolved email/contact filters (zero cross-tenant leak); Law 09-08 erasure hashes/anonymizes Customer/Contact/Threads/Tickets/Registrations + stores lookup hashes (`emailHash`, `subjectHash`).
  - Staff opt-out via authenticated `POST /lifecycle/suppression/staff-opt-out` (`MARKETING_ONLY` / `COMMERCIAL_AND_MARKETING`) + authenticated `GET/POST /marketing/unsubscribe/:token`.
  - JSON & PostgreSQL backups encrypted at rest (`AES-256-GCM` / OpenSSL `AES-256-CBC`), URL query parameters stripped cleanly before `pg_dump`.
