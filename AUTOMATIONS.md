# INNOV MAROC Business OS - Universal Event-Driven Automation Engine

## 1. Workflow Architecture
Implemented in `apps/api/src/modules/automations/automations.module.ts`, `apps/api/src/modules/lifecycle/followup.service.ts`, and `apps/api/src/modules/jobs/jobs.module.ts`:
- **Triggers (`17`)**: `NEW_LEAD`, `NEW_WEBSITE_LEAD`, `INCOMING_EMAIL`, `INCOMING_WHATSAPP`, `NEW_FACEBOOK_LEAD`, `APPOINTMENT_REQUEST`, `APPOINTMENT_CONFIRMED`, `CUSTOMER_REPLY`, `QUOTATION_SENT`, `PAYMENT_RECEIVED`, `INVOICE_OVERDUE`, `TRAINING_APPROACHING`, `REGISTRATION_CONFIRMED`, `TRAINING_COMPLETED`, `CUSTOMER_INACTIVE`, `SUPPORT_TICKET_CREATED`, `CONTRACT_EXPIRING`.
- **Conditions & Conditional Branches**: Multi-operator predicates (`exists`, `equals`, `not_equals`, `contains`, `gt`, `lt`) at workflow root (`conditionsJson`) and per conditional branch (`branchesJson`).
- **Actions (`16`)**: `DELAY` (durable `BackgroundJob` scheduling, zero browser timers), `CLASSIFY_LEAD_AI`, `CALCULATE_PRIORITY`, `ASSIGN_OWNER`, `NOTIFY_OWNER`, `NOTIFY_MANAGER`, `PREPARE_AI_EMAIL_DRAFT`, `CREATE_FOLLOW_UP_TASK`, `CREATE_CONTACT`, `UPDATE_CUSTOMER`, `CHANGE_PIPELINE_STAGE`, `SEND_APPROVED_MESSAGE`, `CREATE_APPOINTMENT_REQUEST`, `CREATE_QUOTATION_DRAFT`, `ADD_MARKETING_SEGMENT`, `ESCALATE`.
- **Lifecycle Controls**: Approval gates (`WAITING_APPROVAL`), retry policies (`maxRetries` -> `DEAD_LETTER`), execution cancellation (`POST /api/v1/automations/executions/:id/cancel`), dry-run testing (`POST /api/v1/automations/workflows/:id/test`), DLQ replay (`POST /api/v1/automations/executions/:id/replay`), and automatic version increments.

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
