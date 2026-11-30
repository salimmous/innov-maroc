# INNOV MAROC OS — Normalized PostgreSQL Schema (`113` Models / `114` Tables / `7` Migrations)

## Overview
- **Engine**: PostgreSQL `16` + Prisma ORM `6.5.0` (`apps/api/prisma/schema.prisma`)
- **Migrations**: `7` deterministic SQL migrations (`20261128205328_init_innov_maroc_os` through `20261130020500_enterprise_hardening_locks_auth_indexes`) applied to `innov_maroc_os` and `innov_maroc_os_test` (`114` physical tables in `public` schema).

## Enterprise Hardening Migration (`20261130020500_enterprise_hardening_locks_auth_indexes`)
- Added `AutomationExecutionStatus.REJECTED` enum state for locked rejected workflows.
- Added `User` session/security columns: `tokenVersion`, `passwordChangedAt`, `mfaLastUsedStep`.
- Added `AutomationWorkflowVersion` (`automation_workflow_versions`) for immutable workflow snapshots (`workflowId`, `version`, `definitionJson`, `createdById`).
- Added `AutomationExecution` durability fields: `lockOwner`, `lockedUntil`, `workflowVersion`, `correlationId`, `executionDepth`, `rejectionReason`, `rejectedById`, `rejectedAt`.
- Added atomic `DocumentCounter` (`document_counters`) sequence table powering concurrent race-free numbering (`DEV-`, `FAC-`, `AVO-`, `PAY-`, `REC-`, `EXP-`, `OPP-`, `SES-`, `REG-`, `CERT-`, `TKT-`, `LD-`, `CUS-`, `FUP-`, `IDN-`, `APT-`, `CTR-`).
- Added `Payment` refund tracking (`refundedAmountMad`, `refundReason`, `refundedAt`, `refundedById`).
- Added CNDP Law 09-08 SHA-256 lookup hashes (`SuppressionEntry.emailHash`, `DataPrivacyRequest.subjectHash`) and additive query/foreign-key indexes across Finance, CRM, Training, Documents, and Automations.

## Domain Inventory
1. **Security, RBAC, HR, Projects & Privacy (`users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `refresh_tokens`, `departments`, `employees`, `employee_attendance`, `projects`, `internal_approval_requests`, `audit_logs`, `data_privacy_requests`, `operational_alert_resolutions`)**
2. **Identity, Lifecycle, Acquisition, Appointments & Follow-Ups (`customer_identities`, `customer_identity_points`, `duplicate_candidates`, `lead_interests`, `consent_records`, `suppression_records`, `customer_preferences`, `acquisition_events`, `customer_activities`, `customer_timeline_events`, `appointment_requests`, `appointments`, `follow_up_rules`, `follow_up_tasks`, `employee_assignments`)**
3. **CRM & Pipeline (`companies`, `contacts`, `customers`, `lead_sources`, `lead_categories`, `pipelines`, `pipeline_stages`, `leads`, `opportunities`, `deals`, `activities`, `tasks`, `notes`, `tags`, `entity_tags`, `custom_fields`, `custom_field_values`)**
4. **Unified Communications (`communication_accounts`, `communication_threads`, `communication_messages`, `message_attachments`, `email_accounts`, `email_threads`, `email_messages`, `email_attachments`, `whatsapp_accounts`, `whatsapp_templates`, `whatsapp_conversations`, `whatsapp_messages`)**
5. **Training ERP (`training_poles`, `training_categories`, `training_subcategories`, `training_programmes`, `trainers`, `programme_trainers`, `training_locations`, `training_rooms`, `training_sessions`, `participants`, `registrations`, `attendance_records`, `certificates`, `training_evaluations`)**
6. **Finance, Contracts, Counters & Documents (`document_counters`, `tax_configurations`, `quotations`, `quotation_items`, `invoices`, `invoice_items`, `payments`, `expenses`, `contracts`, `documents`, `document_access_logs`)**
7. **Support & Customer Portal (`support_tickets`, `support_ticket_messages`, `portal_access_tokens`)**
8. **AI Workforce, Native Automations, Marketing & Integrations (`ai_agents`, `ai_agent_instruction_versions`, `ai_skills`, `ai_skill_versions`, `ai_agent_skill_bindings`, `ai_model_route_policies`, `customer_memory_entries`, `ai_evaluation_cases`, `ai_evaluation_runs`, `ai_agent_executions`, `ai_approvals`, `knowledge_documents`, `automation_workflows`, `automation_workflow_versions`, `automation_executions`, `automation_events`, `background_jobs`, `outbox_events`, `marketing_segments`, `marketing_templates`, `campaigns`, `campaign_recipients`, `suppression_entries`, `integration_accounts`, `integration_events`, `notifications`, `system_settings`)**
