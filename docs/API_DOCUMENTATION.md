# INNOV MAROC OS — Enterprise REST & Realtime API Documentation

## 1. Conventions & Security Contracts
- **Base Prefix**: `/api/v1` | **OpenAPI / Swagger**: `/api/docs` (disabled in `NODE_ENV=production` unless `ENABLE_SWAGGER=true`)
- **Staff Auth**: `Authorization: Bearer <jwt>` + `JwtAuthGuard` (verifies `isActive`, `tokenVersion`, `passwordChangedAt`) + `@RequirePermissions(...)`
- **Customer Portal Auth**: `x-portal-token: im_portal_<hex>` header only (raw tokens generated in URL `#token=` fragment and never persisted in URL query strings)
- **WebSockets (`/events` namespace)**: Socket.IO handshake `auth.token`, joining isolated rooms `user:<id>`, `role:<code>`, and `perm:<code>`
- **Envelope**: `{ "success": true, "data": ..., "meta": { "requestId": "..." } }` (with strict `ValidationPipe` DTO enforcement across endpoints)

---

## 2. Core Endpoints by Domain

### Auth & Account Security (`/api/v1/auth`)
- `POST /auth/login` (strict per-account + IP throttle, RFC 6238 TOTP login replay protection)
- `POST /auth/refresh`, `POST /auth/logout` (validated `LogoutDto`), `GET /auth/me`
- `POST /auth/mfa/setup`, `POST /auth/mfa/enable`, `POST /auth/mfa/disable`
- `POST /auth/password/change` (bumps `tokenVersion` & revokes active refresh sessions)

### CRM & Customer 360 (`/api/v1/crm`)
- `GET /crm/metadata`, `GET/POST /crm/leads`, `GET/PATCH /crm/leads/:id`
- `GET /crm/leads/duplicates`, `POST /crm/leads/:id/merge` (atomic transaction), `POST /crm/leads/bulk`, `POST /crm/leads/:id/convert` (`::uuid FOR UPDATE` lock)
- `POST /crm/leads/import-csv`, `GET /crm/leads/export-csv` (spreadsheet formula-injection escaped)
- `GET /crm/customers`, `GET /crm/customers/:id`, `POST /crm/customers/:id/ai-summary`
- `GET/POST /crm/companies`, `GET/POST /crm/contacts`, `GET/POST /crm/pipelines`, `GET/POST /crm/opportunities`, `GET/POST /crm/calls`, `POST /crm/notes`

### Lifecycle, Acquisition, Appointments & Law 09-08 (`/api/v1/lifecycle`)
- `@Public()` `GET /lifecycle/forms/options`, `POST /lifecycle/forms/restez-informe`, `POST /lifecycle/forms/prendre-rdv` (CAPTCHA nonce + signature verification, deduplication into `OutboxService`)
- `POST /lifecycle/suppression/opt-out`, `@RequirePermissions('crm:write') POST /lifecycle/suppression/staff-opt-out`
- `GET /lifecycle/identities`, `POST /lifecycle/identities/:id/points`, `PATCH /lifecycle/identities/:id/preferences`, `POST /lifecycle/identities/:primaryId/merge`, `POST /lifecycle/duplicates/:id/dismiss`
- `GET /lifecycle/appointments`, `GET /lifecycle/appointments/availability`, `POST /lifecycle/appointments/requests/:id/propose`, `POST /lifecycle/appointments/:id/confirm` (`Africa/Casablanca` TZ & conflict check), `PATCH /lifecycle/appointments/:id/status`
- `GET/POST /lifecycle/follow-ups/rules`, `GET /lifecycle/follow-ups/tasks`, `POST /lifecycle/follow-ups/(schedule|stop|evaluate)`, `POST /lifecycle/follow-ups/tasks/:id/execute`
- `POST /lifecycle/training-sales/recommend`, `POST /lifecycle/opportunities/:id/convert-to-registrations`

### Communications (`/api/v1/communications`)
- `GET /communications/inbox?mailboxId=&folder=&assignedEmployeeId=&whatsappAccountId=` (`EMPLOYEE` mailbox isolation enforced)
- **Outlook**: `GET/POST /communications/outlook/mailboxes`, `POST /communications/outlook/mailboxes/:id/sync-delta`, `POST /communications/outlook/compose`, `PATCH /communications/outlook/threads/:id`, `POST /communications/outlook/ingest`, `POST /communications/outlook/drafts/:id/approve`
- **WhatsApp**: `GET/POST /communications/whatsapp/accounts`, `POST /communications/whatsapp/templates`, `POST /communications/whatsapp/ingest`, `POST /communications/whatsapp/conversations/:id/send`, `POST /communications/whatsapp/conversations/:id/takeover`, `POST /communications/whatsapp/conversations/:id/notes`, `POST /communications/whatsapp/receipts`, `PATCH /communications/whatsapp/conversations/:id`

### Training ERP (`/api/v1/training`)
- `GET /training/taxonomy`, `GET/POST/PATCH /training/programmes`
- `GET/POST /training/trainers`, `GET /training/locations`, `GET/POST /training/sessions`
- `GET/POST /training/registrations`, `GET/POST /training/attendance`
- `GET /training/certificates`, `GET /training/certificates/:id/pdf`, `@Public() GET /training/certificates/verify/:code`, `POST /training/registrations/:id/certificate` (requires `CONFIRMED` registration + attendance validation)
- `GET /training/evaluations`, `POST /training/evaluations`, `GET /training/profitability`

### Finance ERP (`/api/v1/finance`)
- `GET /finance/overview`, `GET/POST /finance/tax-configurations`
- `GET/POST /finance/quotations`, `POST /finance/quotations/:id/approve`, `PATCH /finance/quotations/:id/status`, `GET /finance/quotations/:id/pdf`, `POST /finance/quotations/:id/convert-to-invoice` (`::uuid FOR UPDATE` lock)
- `GET/POST /finance/invoices`, `PATCH /finance/invoices/:id/status`, `GET /finance/invoices/:id/pdf`, `POST /finance/invoices/:id/credit-note`
- `GET/POST /finance/payments`, `POST /finance/payments/:id/verify`, `POST /finance/payments/:id/reconcile`, `POST /finance/payments/:id/refund` (`finance:approve`, atomic invoice balance recompute + AuditLog), `GET /finance/payments/:id/receipt-pdf`
- `GET/POST /finance/expenses`, `PATCH /finance/expenses/:id/status`

### Support & Customer Portal (`/api/v1/support`, `/api/v1/portal`)
- `GET/POST /support/tickets`, `GET /support/tickets/:id`, `POST /support/tickets/:id/messages`, `PATCH /support/tickets/:id`
- `GET/POST /portal/admin/tokens`, `POST /portal/admin/tokens/:id/revoke`
- **Customer Portal (`x-portal-token`, deny-by-default scopes)**: `GET /portal/me`, `PATCH /portal/me`, `GET /portal/documents/:id/download`, `GET /portal/quotations/:id/pdf`, `GET /portal/invoices/:id/pdf`, `GET /portal/payments/:id/receipt-pdf`, `GET /portal/certificates/:id/pdf`, `POST /portal/appointments`, `POST /portal/tickets`, `POST /portal/tickets/:id/messages`

### Team, Tasks, Documents, Marketing, Reports & Settings
- **Team & Tasks (`/api/v1/team`, `/api/v1/tasks`)**: Employees, departments, roles, `PUT /team/roles/:id/permissions`, performance analytics, projects, attendance, approvals, notifications, tasks & scoped calendar.
- **Documents & Contracts (`/api/v1/documents`)**: Magic-byte + `15 MB` `POST /documents/upload`, `GET /documents/:id/download` (`nosniff`), contracts CRUD.
- **AI Workforce (`/api/v1/ai`)**: Agents catalog, `POST /ai/workforce/execute`, `POST /ai/orchestrate`, `POST /ai/agents/:slug/execute` (domain RBAC enforced), skills registry, memory store, gateway policies/telemetry, eval runs (`dryRun` option), `POST /ai/executions/:id/review` (executes queued actions on approval).
- **Native Automations (`/api/v1/automations`)**: `GET/POST/PATCH /automations/workflows`, `GET /automations/workflows/:id/versions`, `POST /automations/workflows/validate`, `PATCH /automations/workflows/:id/toggle`, `POST /automations/workflows/:id/test`, `POST /automations/trigger`, `GET /automations/executions`, `POST /automations/executions/:id/(approve|reject|pause|resume|replay|cancel)`.
- **Marketing (`/api/v1/marketing`)**: Segments, templates, campaigns, analytics, `@Public() GET/POST /marketing/unsubscribe/:token`.
- **Integrations & Settings (`/api/v1/integrations`, `/api/v1/settings`)**: Adapters list (`NATIVE_AUTOMATION` without legacy `n8n`), MS Graph OAuth/refresh, Outbox list/dispatch/replay, fail-closed HMAC webhooks (`signed`, `whatsapp`, `facebook-leads`, `website`, `microsoft-graph`), `GET /health`, audit logs, queue stats & dead-letter job replay (`POST /settings/queues/:id/replay`), AES-256-GCM encrypted backups & verification, Law 09-08 subject portability/erasure.
