# INNOV MAROC OS — Native Automation Engine

INNOV MAROC OS executes all event orchestration, retries, delayed timers, conditional branching, approvals, and background queues **100% natively** using NestJS, Prisma/PostgreSQL, and BullMQ. External `n8n` dependencies and adapters have been completely removed.

---

## 1. Architecture & Event Flow

1. **Transactional Outbox (`OutboxService` — `apps/api/src/modules/jobs/outbox.service.ts`)**:
   - Domain mutations enqueue outbox events (`idempotencyKey`, `destination = 'NATIVE_AUTOMATION'`, `status = 'PENDING'`) atomically inside PostgreSQL transactions (`enqueue(..., tx)`).
   - `scheduledDispatch()` (`EVERY_30_SECONDS`) recovers stale `PROCESSING` locks older than 5 minutes, claims due rows using `FOR UPDATE SKIP LOCKED`, and fans out to **all 17 registered `AutomationTriggerType` Outbox subscribers** in `AutomationsService` or signed `EXTERNAL_WEBHOOK` endpoints (with SSRF private-IP blocking).
   - Failed dispatches apply exponential backoff up to `maxRetries` and move exhausted rows to `DEAD_LETTER` (`POST /api/v1/integrations/outbox/:id/replay`).

2. **Durable Background Queue (`JobsService` — `apps/api/src/modules/jobs/jobs.module.ts`)**:
   - Connects to Redis/BullMQ when `REDIS_ENABLED=true` with duplicated `IORedis` worker connections and safe UUID validation on custom `jobId` lookups (preventing `P2023`).
   - Degrades seamlessly to PostgreSQL `pollDueDatabaseJobs()` with `$executeRaw` atomic stale-job & poison-pill DLQ recovery when Redis is disabled or unavailable locally.

---

## 2. Hardened Workflow Orchestrator (`AutomationsService` — `apps/api/src/modules/automations/automations.module.ts`)

- **All 17 Canonical Triggers**: `NEW_LEAD`, `NEW_WEBSITE_LEAD`, `INCOMING_EMAIL`, `INCOMING_WHATSAPP`, `NEW_FACEBOOK_LEAD`, `APPOINTMENT_REQUEST`, `APPOINTMENT_CONFIRMED`, `CUSTOMER_REPLY`, `QUOTATION_SENT`, `PAYMENT_RECEIVED`, `INVOICE_OVERDUE`, `TRAINING_APPROACHING`, `REGISTRATION_CONFIRMED`, `TRAINING_COMPLETED`, `CUSTOMER_INACTIVE`, `SUPPORT_TICKET_CREATED`, `CONTRACT_EXPIRING`.
- **Scheduled Triggers**: Background `@Cron` sweeps emit `INVOICE_OVERDUE` (`FinanceService`), `TRAINING_APPROACHING` (`TrainingService`), `CUSTOMER_INACTIVE` / `CONTRACT_EXPIRING` (`IdentityService`), overdue task escalation (`TasksService`), and `SCHEDULED` campaign dispatches (`MarketingService`).
- **Concurrency, Locks, Versioning & Crash Recovery**:
  - Atomic `AutomationEvent` claim + `P2002` idempotent execution creation (`createExecutionIdempotent`) + execution lease (`lockOwner`, `lockedUntil`).
  - Every workflow save records immutable `AutomationWorkflowVersion` snapshots (`GET /automations/workflows/:id/versions`) and pins active runs to `workflowVersion`.
  - `@Cron` `recoverStaleExecutions()` recovers stalled `RUNNING` executions automatically; execution depth limit (`> 5`) prevents cyclic recursion loops.
- **Security & State Machine Enforcement**:
  - Untrusted caller payloads strip internal keys (`_authContext`, `actorPermissions`, `approved`, `actorUserId`); `SEND_APPROVED_MESSAGE` never trusts `payload.approved === true`.
  - Centralized `WORKFLOW_ACTION_REGISTRY` (`GET /automations/action-registry`) validates caller/owner RBAC (`deny-by-default`), action timeouts, and audit logging.
  - Strict transitions: `approveAndResume` requires matching `approvalRoleCode`; `rejectExecution` locks execution to `REJECTED` (non-replayable); `pauseExecution` rejects `WAITING_APPROVAL`; `resumeExecution` requires prior `approvedById` when `requiresApproval === true`; `cancelExecution` atomically cancels pending `BackgroundJob` timers.
  - Condition evaluator (`evaluateConditions`) blocks prototype-pollution keys (`__proto__`, `constructor`, `prototype`) and prevents coercing `null`/`""` values to `0`.
- **Workflow Builder Studio (`apps/web/src/app/(workspace)/automations/page.tsx`)**:
  - Displays all `17` trigger types, real seeded `ROLE_MATRIX` approver roles (`SUPER_ADMIN`, `COMPANY_OWNER`, `ADMINISTRATOR`, `MANAGER`, `FINANCE`, `COMMERCIAL`, `TRAINING_MANAGER`), multi-condition/multi-action branch preservation, approval `Approve`/`Reject` actions, and trace log inspector.
