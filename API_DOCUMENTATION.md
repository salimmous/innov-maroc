# INNOV MAROC Business OS - Complete API Documentation

> Authoritative enterprise specification in [docs/API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md).

## Conventions
- **Base Prefix**: `/api/v1` | **OpenAPI / Swagger**: `http://localhost:4000/api/docs`
- **Staff Auth**: `Authorization: Bearer <jwt>` + RBAC `@RequirePermissions(...)`
- **Customer Portal Auth**: `x-portal-token: im_portal_<hex>` (SHA-256 hashed, tenant-scoped)
- **Envelope**: `{ "success": true, "data": ..., "meta": { "requestId": "..." } }`

## Endpoints by Domain

### 1. Authentication & TOTP 2FA (`/api/v1/auth`)
- `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`
- `POST /auth/mfa/setup`, `POST /auth/mfa/enable`, `POST /auth/mfa/disable`, `POST /auth/password/change`

### 2. CRM & Customer 360 (`/api/v1/crm`)
- `GET /crm/metadata`, `GET /crm/leads`, `POST /crm/leads`, `GET /crm/leads/:id`, `PATCH /crm/leads/:id`
- `GET /crm/leads/duplicates`, `POST /crm/leads/:id/merge`, `POST /crm/leads/bulk`, `POST /crm/leads/:id/convert`
- `POST /crm/leads/import-csv`, `GET /crm/leads/export-csv`
- `GET /crm/customers`, `GET /crm/customers/:id` (Unified Customer 360 including identity, communications, appointments, opportunities, quotes, invoices, payments, registrations, support tickets, contracts, documents, notes, AI intelligence, risk indicators), `POST /crm/customers/:id/ai-summary`
- `GET /crm/companies`, `POST /crm/companies`, `GET /crm/contacts`, `POST /crm/contacts`, `GET /crm/pipelines`, `POST /crm/pipelines`, `GET /crm/opportunities`, `POST /crm/opportunities`, `GET /crm/calls`, `POST /crm/calls`, `POST /crm/notes`

### 3. Customer Lifecycle, Website Forms, Appointments & Follow-Ups (`/api/v1/lifecycle`)
- `GET /lifecycle/forms/options`, `POST /lifecycle/forms/restez-informe`, `POST /lifecycle/forms/prendre-rdv`, `POST /lifecycle/suppression/opt-out`
- `GET /lifecycle/identities`, `POST /lifecycle/identities/:id/points`, `PATCH /lifecycle/identities/:id/preferences`
- `GET /lifecycle/duplicates`, `POST /lifecycle/identities/:primaryId/merge`, `POST /lifecycle/duplicates/:id/dismiss`
- `GET /lifecycle/acquisition/events`, `POST /lifecycle/acquisition/ingest`, `POST /lifecycle/acquisition/events/:id/replay`
- `GET /lifecycle/appointments/requests`, `GET /lifecycle/appointments`, `GET /lifecycle/appointments/availability`, `POST /lifecycle/appointments/requests/:id/propose`, `POST /lifecycle/appointments/:id/confirm`, `PATCH /lifecycle/appointments/:id/status`
- `GET /lifecycle/follow-ups/rules`, `POST /lifecycle/follow-ups/rules`, `GET /lifecycle/follow-ups/tasks`, `POST /lifecycle/follow-ups/schedule`, `POST /lifecycle/follow-ups/stop`, `POST /lifecycle/follow-ups/evaluate`, `POST /lifecycle/follow-ups/tasks/:id/execute`
- `POST /lifecycle/training-sales/recommend`, `POST /lifecycle/opportunities/:id/convert-to-registrations`

### 4. Multi-Mailbox Outlook & Multi-Number WhatsApp (`/api/v1/communications`)
- `GET /communications/inbox?mailboxId=&folder=&assignedEmployeeId=&whatsappAccountId=`
- **Outlook**: `GET /communications/outlook/mailboxes`, `POST /communications/outlook/mailboxes`, `POST /communications/outlook/mailboxes/:id/sync-delta`, `POST /communications/outlook/compose`, `PATCH /communications/outlook/threads/:id`, `POST /communications/outlook/ingest`, `POST /communications/outlook/drafts/:id/approve`
- **WhatsApp**: `GET /communications/whatsapp/accounts`, `POST /communications/whatsapp/accounts`, `POST /communications/whatsapp/templates`, `POST /communications/whatsapp/ingest`, `POST /communications/whatsapp/conversations/:id/send`, `POST /communications/whatsapp/conversations/:id/takeover`, `POST /communications/whatsapp/conversations/:id/notes`, `POST /communications/whatsapp/receipts`, `PATCH /communications/whatsapp/conversations/:id`

### 5. Training ERP & Profitability (`/api/v1/training`)
- `GET /training/taxonomy`, `GET /training/programmes`, `GET /training/programmes/:id`, `POST /training/programmes`, `PATCH /training/programmes/:id`
- `GET /training/trainers`, `POST /training/trainers`, `GET /training/locations`
- `GET /training/sessions`, `GET /training/sessions/:id`, `POST /training/sessions`, `GET /training/sessions/:id/materials`
- `GET /training/registrations`, `POST /training/registrations`, `GET /training/attendance`, `POST /training/attendance`
- `GET /training/certificates`, `GET /training/certificates/:id/pdf`, `GET /training/certificates/verify/:code` (`@Public()`), `POST /training/registrations/:id/certificate`
- `GET /training/evaluations`, `POST /training/evaluations`, `GET /training/profitability`

### 6. Finance ERP (`/api/v1/finance`)
- `GET /finance/overview`, `GET /finance/tax-configurations`, `POST /finance/tax-configurations`
- `GET /finance/quotations`, `POST /finance/quotations`, `POST /finance/quotations/:id/approve`, `PATCH /finance/quotations/:id/status`, `GET /finance/quotations/:id/pdf`, `POST /finance/quotations/:id/convert-to-invoice`
- `GET /finance/invoices`, `POST /finance/invoices`, `PATCH /finance/invoices/:id/status`, `GET /finance/invoices/:id/pdf`, `POST /finance/invoices/:id/credit-note`
- `GET /finance/payments`, `POST /finance/payments`, `POST /finance/payments/:id/verify`, `POST /finance/payments/:id/reconcile`, `GET /finance/payments/:id/receipt-pdf`
- `GET /finance/expenses`, `POST /finance/expenses`, `PATCH /finance/expenses/:id/status`

### 7. Customer Support & External Customer Portal (`/api/v1/support`, `/api/v1/portal`)
- **Support**: `GET /support/tickets`, `GET /support/tickets/:id`, `POST /support/tickets`, `POST /support/tickets/:id/messages`, `PATCH /support/tickets/:id`
- **Portal Staff Admin**: `GET /portal/admin/tokens`, `POST /portal/admin/tokens`, `POST /portal/admin/tokens/:id/revoke`
- **External Customer Portal (`x-portal-token`)**: `GET /portal/me`, `GET /portal/documents/:id/download`, `PATCH /portal/me`, `POST /portal/appointments`, `POST /portal/tickets`, `POST /portal/tickets/:id/messages`

### 8. HR, Projects, Tasks, Documents & Contracts (`/api/v1/team`, `/api/v1/tasks`, `/api/v1/documents`)
- **HR & Team**: `GET /team/employees`, `POST /team/employees`, `PATCH /team/employees/:id`, `GET /team/departments`, `POST /team/departments`, `GET /team/roles`, `PUT /team/roles/:id/permissions`, `GET /team/performance`, `GET /team/projects`, `POST /team/projects`, `PATCH /team/projects/:id`, `GET /team/attendance`, `POST /team/attendance`, `GET /team/approvals`, `POST /team/approvals`, `POST /team/approvals/:id/decide`, `GET /team/notifications`
- **Tasks**: `GET /tasks`, `GET /tasks/calendar`, `POST /tasks`, `PATCH /tasks/:id/status`
- **Documents & Contracts**: `GET /documents`, `POST /documents/upload`, `GET /documents/:id/download`, `DELETE /documents/:id`, `GET /documents/contracts`, `POST /documents/contracts`, `PATCH /documents/contracts/:id`

### 9. AI Orchestrator, Knowledge Base, Automations, Marketing, Reports & Privacy
- **AI & KB (`/api/v1/ai`)**: `GET /ai/agents`, `GET /ai/workforce/agents`, `POST /ai/workforce/execute`, `POST /ai/workforce/agents/:id/instructions`, `GET/POST /ai/skills`, `GET/POST /ai/gateway/policies`, `GET/POST /ai/memory`, `POST /ai/evaluations/run`, `GET /ai/analytics`, `PATCH /ai/agents/:id`, `POST /ai/agents/:id/pause`, `POST /ai/agents/:id/resume`, `POST /ai/orchestrate`, `POST /ai/agents/:slug/execute`, `GET /ai/executions`, `POST /ai/executions/:id/review`, `POST /ai/executions/:id/handover`, `GET /ai/approvals`, `GET /ai/knowledge`, `POST /ai/knowledge`
- **Automations (`/api/v1/automations`)**: `GET /automations/workflows`, `POST /automations/workflows/validate`, `POST /automations/workflows`, `PATCH /automations/workflows/:id`, `PATCH /automations/workflows/:id/toggle`, `POST /automations/workflows/:id/test`, `POST /automations/trigger`, `GET /automations/metrics`, `GET /automations/action-registry`, `GET /automations/executions`, `POST /automations/executions/:id/approve`, `POST /automations/executions/:id/pause`, `POST /automations/executions/:id/resume`, `POST /automations/executions/:id/replay`, `POST /automations/executions/:id/cancel`
- **Marketing (`/api/v1/marketing`)**: `GET/POST /marketing/segments`, `GET/POST /marketing/templates`, `GET/POST /marketing/campaigns`, `POST /marketing/campaigns/:id/launch`, `GET /marketing/analytics`, `POST /marketing/unsubscribe/:token`
- **Executive Reports (`/api/v1/reports`)**: `GET /reports/dashboard`, `GET /reports/customer-operations`, `POST /reports/alerts/:alertKey/resolve`, `POST /reports/intelligent-ops/escalate`, `GET /reports/analytics`, `GET /reports/export?domain=&format=&from=&to=`
- **Settings, Integrations & Law 09-08 Privacy**: `GET /health`, `GET/PUT /settings`, `GET /settings/audit-logs`, `GET /settings/queues`, `GET/POST /settings/backups`, `POST /settings/backups/:filename/verify`, `GET /settings/privacy/requests`, `POST /settings/privacy/export`, `POST /settings/privacy/erasure-requests`, `POST /settings/privacy/erasure-requests/:id/execute`, `GET /integrations`, `GET /integrations/microsoft-graph/oauth-url`, `GET /integrations/microsoft-graph/callback`, `POST /integrations/microsoft-graph/refresh/:mailboxId`, `POST /integrations/:adapterKey/configure`, `/integrations/outbox*`, `/integrations/webhooks/signed`, `/integrations/webhooks/whatsapp`, `/integrations/webhooks/website`, `/integrations/webhooks/microsoft-graph`
