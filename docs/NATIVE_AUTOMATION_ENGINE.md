# INNOV MAROC OS - Native Automation Engine

INNOV MAROC OS executes all event orchestration, retries, delayed timers, conditional branching, and approvals natively using NestJS, Prisma/PostgreSQL, and BullMQ. External `n8n` tooling has been completely removed.

## 1. Architecture & Event Flow
1. **Transactional Outbox (`OutboxService` in `apps/api/src/modules/jobs/outbox.service.ts`)**:
   - Domain mutations enqueue events (`idempotencyKey`, `destination = 'NATIVE_AUTOMATION'`, `status = 'PENDING'`) atomically inside PostgreSQL transactions.
   - `scheduledDispatch()` runs every `30s`, recovers stale `PROCESSING` locks older than 5 minutes, claims due rows atomically (`updateMany`), and dispatches to registered in-process subscribers (`registerSubscriber`) or optional `EXTERNAL_WEBHOOK` targets when `OUTBOUND_WEBHOOK_BASE_URL` is configured.
   - Failures apply exponential backoff up to `maxRetries`, transitioning exhausted events to `DEAD_LETTER` (`POST /api/v1/integrations/outbox/:id/replay` for manual replay).
2. **Background Queue (`JobsService` in `apps/api/src/modules/jobs/jobs.module.ts`)**:
   - Connects to Redis/BullMQ when `REDIS_ENABLED=true`, creating one dedicated duplicated `IORedis` connection per BullMQ `Worker` and binding handlers registered before or after initialization.
   - Synchronizes BullMQ `ACTIVE`, `COMPLETED`, `RETRY_SCHEDULED`, and `DEAD_LETTER` transitions to `background_jobs`.
   - Degrades cleanly to PostgreSQL polling when Redis is unavailable (`pollDueDatabaseJobs()` with stale `ACTIVE` >5 min recovery and atomic claims). Missing handlers raise explicit errors rather than marking `COMPLETED`.

## 2. Workflow Orchestrator (`AutomationsService`)
- **Subscriptions & Delay Handler (`OnModuleInit`)**:
  - Registers `automations-delayed:delayed-workflow-step` on `JobsService` to resume delayed workflows idempotently.
  - Registers Outbox subscriber for `LEAD_CREATED` events (`NEW_WEBSITE_LEAD` / `NEW_LEAD`).
- **Atomic Event Locking**: `triggerEvent` acquires conditional locks on `automation_events` only when unlocked or expired.
- **Step Idempotency & `DELAY`**:
  - Each step writes deterministic keys (`main:<idx>:<type>`, `branch:<bIdx>:<idx>:<type>`) to `stepLogsJson` and persists incrementally.
  - On `DELAY`, execution transitions to `PENDING`, schedules the delayed background job with `resumeFromIndex = i + 1`, and halts remaining steps until resumed.
- **Centralized Action Registry, Timeouts & Parallel Branches**: `WORKFLOW_ACTION_REGISTRY` (`GET /automations/action-registry`) validates every action before execution, enforces workflow allowlists (`escalationConfigJson.allowedActions`) and actor `requiredPermission` bounds, rejects unapproved `SEND_APPROVED_MESSAGE`, enforces per-action `timeoutMs` limits, records `AUTOMATION_ACTION_EXECUTED` audit logs, and supports parallel conditional branches (`escalationConfigJson.parallelBranches === true`).
- **Operators & Controls**:
  - `evaluateConditions` supports `AND` / `OR` logic, nested dot-path lookup, and `exists`, `equals`, `not_equals`, `contains`, `not_contains`, `in`, `gt`, `lt`.
  - `SEND_APPROVED_MESSAGE` verifies human approval and suppression lists before live SMTP sending (`nodemailer`) or returns `AWAITING_PROVIDER_CREDENTIALS`.
  - `ADD_MARKETING_SEGMENT` enforces consent & suppression rules and appends non-duplicate contact references to `marketing_segments.filter_criteria_json`.
  - Endpoints: `GET /automations/workflows`, `POST /automations/workflows/validate`, `POST /automations/workflows`, `PATCH /automations/workflows/:id`, `PATCH /automations/workflows/:id/toggle`, `POST /automations/workflows/:id/test`, `GET /automations/metrics`, `GET /automations/executions`, `POST /automations/executions/:id/(approve|pause|resume|replay|cancel)`.
- **Frontend Builder (`apps/web/src/app/(workspace)/automations/page.tsx`)**:
  - Interactive node graph preview, workflow creation/editing modal with ordered steps, configurable `DELAY` minutes, conditional branches, role-based approval selector, graph validator, metrics cards, step-log inspector, and `ConfirmDialog` for execution cancellation.
