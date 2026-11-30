# INNOV MAROC Business OS - Normalized PostgreSQL Schema

## Overview
- **Engine**: PostgreSQL `16` + Prisma ORM (`6.5.0`)
- **Migrations**: 6 deterministic SQL migrations (`20261128205328_init_innov_maroc_os` through `20261130001819_additive_indexes_and_native_outbox`)
- **Total Database Footprint**: **111 Prisma models (`112` physical tables including `_prisma_migrations`)** with UUID v4 primary keys, foreign-key constraints, composite indexes, and `deleted_at` soft-delete protection on core records. Notice detailed table inventory and migration ledger in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Core Entity Relationship Spine

```mermaid
erDiagram
  CUSTOMER_IDENTITY ||--o{ CUSTOMER_IDENTITY_POINT : normalizes
  CUSTOMER_IDENTITY ||--o| CUSTOMER : unifies
  COMPANY ||--o| CUSTOMER : corporate_account
  COMPANY ||--o{ CONTACT : employs
  CUSTOMER ||--o{ LEAD : originates
  CUSTOMER ||--o{ OPPORTUNITY : pipeline
  CUSTOMER ||--o{ QUOTATION : receives
  QUOTATION ||--o{ INVOICE : converts_to
  INVOICE ||--o{ PAYMENT : verified_by
  CUSTOMER ||--o{ CONTRACT : signs
  CUSTOMER ||--o{ SUPPORT_TICKET : opens
  SUPPORT_TICKET ||--o{ SUPPORT_TICKET_MESSAGE : threads
  CUSTOMER ||--o{ PORTAL_ACCESS_TOKEN : authorizes_portal
  TRAINING_PROGRAMME ||--o{ TRAINING_SESSION : schedules
  TRAINING_SESSION ||--o{ REGISTRATION : enrolls
  REGISTRATION ||--o| CERTIFICATE : issues
```

## Table Inventory by Domain

1. **Security, RBAC, HR, Projects & Privacy (`14` tables)**
   - `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `refresh_tokens`, `departments`, `employees`, `employee_attendance`, `projects`, `internal_approval_requests`, `audit_logs`, `data_privacy_requests`, `operational_alert_resolutions`
2. **Central Identity, Lifecycle, Acquisition, Appointments & Follow-Ups (`15` tables)**
   - `customer_identities`, `customer_identity_points`, `duplicate_candidates`, `lead_interests`, `consent_records`, `suppression_records`, `customer_preferences`, `acquisition_events`, `customer_activities`, `customer_timeline_events`, `appointment_requests`, `appointments`, `follow_up_rules`, `follow_up_tasks`, `employee_assignments`
3. **CRM & Commercial Pipeline (`14` tables)**
   - `companies`, `contacts`, `customers`, `lead_sources`, `lead_categories`, `pipelines`, `pipeline_stages`, `leads`, `opportunities`, `deals`, `activities`, `tasks`, `notes`, `tags`, `entity_tags`, `custom_fields`, `custom_field_values`
4. **Multi-Mailbox Outlook, Multi-Number WhatsApp & Unified Comms (`12` tables)**
   - `communication_accounts`, `communication_threads`, `communication_messages`, `message_attachments`, `email_accounts`, `email_threads`, `email_messages`, `email_attachments`, `whatsapp_accounts`, `whatsapp_templates`, `whatsapp_conversations`, `whatsapp_messages`
5. **Complete Training ERP (`14` tables)**
   - `training_poles`, `training_categories`, `training_subcategories`, `training_programmes`, `trainers`, `programme_trainers`, `training_locations`, `training_rooms`, `training_sessions`, `participants`, `registrations`, `attendance_records`, `certificates`, `training_evaluations`
6. **Finance ERP, Contracts & Documents (`10` tables)**
   - `tax_configurations`, `quotations`, `quotation_items`, `invoices`, `invoice_items`, `payments`, `expenses`, `contracts`, `documents`, `document_access_logs`
7. **Customer Support & External Customer Portal (`3` tables)**
   - `support_tickets`, `support_ticket_messages`, `portal_access_tokens`
8. **AI Orchestrator, Knowledge Base, Automations, Marketing & Integrations (`13` tables)**
   - `ai_agents`, `ai_agent_executions`, `ai_approvals`, `knowledge_documents`, `automation_workflows`, `automation_executions`, `automation_events`, `background_jobs`, `marketing_segments`, `marketing_templates`, `campaigns`, `campaign_recipients`, `suppression_entries`, `integration_accounts`, `integration_events`, `notifications`, `system_settings`
