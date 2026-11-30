# INNOV MAROC Business OS - Native Event-Driven Automation Engine

> Authoritative documentation moved to [docs/NATIVE_AUTOMATION_ENGINE.md](docs/NATIVE_AUTOMATION_ENGINE.md). No external `n8n` service is used.

## 1. Workflow Architecture
Implemented natively in `apps/api/src/modules/automations/automations.module.ts`, `apps/api/src/modules/lifecycle/followup.service.ts`, and `apps/api/src/modules/jobs/` (`JobsService` + `OutboxService`):
- **Triggers (`17`)**: `NEW_LEAD`, `NEW_WEBSITE_LEAD`, `INCOMING_EMAIL`, `INCOMING_WHATSAPP`, `NEW_FACEBOOK_LEAD`, `APPOINTMENT_REQUEST`, `APPOINTMENT_CONFIRMED`, `CUSTOMER_REPLY`, `QUOTATION_SENT`, `PAYMENT_RECEIVED`, `INVOICE_OVERDUE`, `TRAINING_APPROACHING`, `REGISTRATION_CONFIRMED`, `TRAINING_COMPLETED`, `CUSTOMER_INACTIVE`, `SUPPORT_TICKET_CREATED`, `CONTRACT_EXPIRING`.
- **Conditions & Branches**: Multi-operator predicates (`exists`, `equals`, `not_equals`, `contains`, `not_contains`, `in`, `gt`, `lt`) with `AND`/`OR` logic and optional parallel branches (`escalationConfigJson.parallelBranches`).
- **Authorized Action Registry (`16` actions)**: Enforced via `WORKFLOW_ACTION_REGISTRY` with per-action RBAC permission checks, allowlist validation, bounded step timeouts, step idempotency keys, and audit logs (`DELAY`, `CLASSIFY_LEAD_AI`, `CALCULATE_PRIORITY`, `ASSIGN_OWNER`, `NOTIFY_OWNER`, `NOTIFY_MANAGER`, `PREPARE_AI_EMAIL_DRAFT`, `CREATE_FOLLOW_UP_TASK`, `CREATE_CONTACT`, `UPDATE_CUSTOMER`, `CHANGE_PIPELINE_STAGE`, `SEND_APPROVED_MESSAGE`, `CREATE_APPOINTMENT_REQUEST`, `CREATE_QUOTATION_DRAFT`, `ADD_MARKETING_SEGMENT`, `ESCALATE`).
- **Lifecycle Controls**: Role-gated approvals (`WAITING_APPROVAL` + `approvalRoleCode`), `PENDING` durable `DELAY`/manual pause (`pause`/`resume`), retry policies (`maxRetries` -> `DEAD_LETTER`), cancellation, dry-run validation/testing (`POST /automations/workflows/validate` & `/test`), metrics (`GET /automations/metrics`), action registry inspection (`GET /automations/action-registry`), and DLQ replay.

## 2. Pre-Built Enterprise Workflows (9 Seeded)
1. Lead qualification, owner assignment, and AI email draft (`NEW_WEBSITE_LEAD`)
2. Outlook inbound analysis and 12h response task (`INCOMING_EMAIL`)
3. WhatsApp inbound routing and 24h window task (`INCOMING_WHATSAPP`)
4. Appointment request advisor assignment and slot proposal reminder (`APPOINTMENT_REQUEST`)
5. Sent quotation pipeline progression and CSF follow-up (`QUOTATION_SENT`)
6. Overdue invoice recovery task with approval gate (`INVOICE_OVERDUE`)
7. Approaching training session logistics and participant convocations (`TRAINING_APPROACHING`)
8. Inactive B2B customer retention outreach (`CUSTOMER_INACTIVE`)
9. Support ticket SLA assignment and notification (`SUPPORT_TICKET_CREATED`)

## 3. Persistent UTC Follow-Up Sequences & Immediate Stop
- `J0 / J+2 / J+5 / J+10 manager escalation / J+15 nurturing` sequences stored in `follow_up_tasks` and evaluated by server-side UTC cron.
- **Immediate Stop**: Halts instantly upon `CUSTOMER_REPLIED`, `CUSTOMER_DECLINED`, `DO_NOT_CONTACT`, `OPPORTUNITY_WON`, `OPPORTUNITY_LOST`, `HUMAN_TAKEOVER`, or `MARKETING_UNSUBSCRIBED`.
