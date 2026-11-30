# INNOV MAROC Business OS - Enterprise Security, Privacy & Law 09-08 Governance

## 1. Authentication, Sessions & Two-Factor Authentication (2FA)
- **Passwords**: `bcryptjs` (`cost = 12`).
- **Sessions**: Short-lived signed JWT access tokens (`Authorization: Bearer`) + 384-bit rotating refresh tokens stored solely as `SHA-256` hashes in `refresh_tokens` with automatic revocation on logout or password change.
- **2FA (TOTP)**: RFC 6238 HMAC-SHA1 TOTP (`POST /api/v1/auth/mfa/setup`, `/enable`, `/disable`) with seeds encrypted via `AES-256-GCM`.

## 2. RBAC, Department & Record-Level Access Control
- **10 System Roles & 35 Granular Permissions**: Enforced globally via `JwtAuthGuard` and `PermissionsGuard`.
- **Record & Document Isolation**:
  - Standard employees (`EMPLOYEE`) are restricted to their own assigned/created tasks in `TasksService`, blocked (`403 Forbidden`) from `finance:*`, `portal:manage`, and `privacy:manage`, and blocked from downloading `INVOICE_PDF`, `QUOTATION_PDF`, and `CONTRACT` files.
  - **External Customer Portal Isolation (`PortalModule`)**: Portal tokens (`im_portal_<hex>`) are stored strictly as `SHA-256` hashes (`portal_access_tokens`). Every portal endpoint scopes queries to `session.customerId`, filters out `isInternal: true` support messages, and excludes `INTERNAL` documents.

## 3. Secret Vault, Audit Trails & Input Hardening
- **Encryption at Rest**: OAuth tokens, WhatsApp Cloud keys, integration credentials, and MFA secrets are encrypted using authenticated `AES-256-GCM` derived from `ENCRYPTION_MASTER_KEY` and never returned to the frontend.
- **Immutable Audit Logs**: `EnvelopeAndAuditInterceptor` logs every mutating HTTP request into `audit_logs` while automatically redacting `/password|secret|token|key|authorization|totp|code/i`.
- **Transport & Content Safety**: `helmet` headers, `@nestjs/throttler` (`180 req/min`), Prisma parameterized SQL, inbound HTML script/event sanitization, and 15 MB MIME-validated `SHA-256` file uploads.

## 4. Moroccan Law 09-08 (CNDP) & GDPR Compliance
- **Consent & Suppression**: Auditable `consent_records` with privacy policy version + timestamp, separate marketing vs transactional suppression (`suppression_records`, `transactional_allowed = true`), and CNDP PII redaction prior to external LLM calls.
- **Subject Data Portability & Right to Erasure**:
  - `POST /api/v1/settings/privacy/export`: Generates complete JSON portability archive logged in `data_privacy_requests` and `audit_logs`.
  - `POST /api/v1/settings/privacy/erasure-requests` & `/:id/execute`: Approval-gated pseudonymization workflow that scrubs personal contact/lead/identity fields, revokes portal tokens, adds permanent suppression, and preserves statutory Moroccan accounting ledger totals/invoices as required by tax law.

---

## Autonomous AI Security & Prompt Injection Defense (Added 2026-11-29)
- **Prompt Injection Guard (`AiPolicyGuardService`)**: Deterministically inspects all workforce inputs and customer memory writes for instruction override, role hijack/jailbreak, secret exfiltration, destructive SQL/command injection, and delimiter spoofing. Blocked payloads emit `SECURITY_PROMPT_INJECTION_BLOCKED` in `audit_logs`, set `injection_flagged = true`, and mark executions `BLOCKED_POLICY`.
- **Deterministic Autonomous Execution Boundary**: Approved routine operations (`classify_intent`, `recommend_training`, `score_lead`, `create_internal_task`, `write_customer_memory`, `generate_executive_brief`) execute autonomously with schema validation, post-execution database verification, and `AI_AUTONOMOUS_EXECUTION_VERIFIED` audit logs. Sensitive operations (`execute_payment`, `issue_refund`, `approve_unapproved_discount`, `send_binding_quote`, `sign_contract`, `delete_critical_record`, `modify_tax_rule`, `bulk_marketing_send`, or any unapproved discount >0%) deterministically gate to `PENDING_APPROVAL` (`ai_approvals` + `AI_ACTION_GATED_APPROVAL` audit log).
- **Webhook Authenticity**: Timing-safe HMAC-SHA256 validation enforced across Website (`x-innov-signature`), Signed Inbound (`POST /integrations/webhooks/signed`), WhatsApp Cloud (`x-hub-signature-256`, fail-closed in production), and Microsoft Graph (`clientState`, fail-closed in production). See [docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md).
