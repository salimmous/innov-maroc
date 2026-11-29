-- CreateEnum
CREATE TYPE "AiAutonomyLevel" AS ENUM ('LEVEL_1_ASSISTANT', 'LEVEL_2_SUPERVISED', 'LEVEL_3_CONTROLLED_AUTONOMY');

-- CreateEnum
CREATE TYPE "EmailLifecycleStatus" AS ENUM ('RECEIVED', 'PROCESSING', 'CLASSIFIED', 'ASSIGNED', 'AI_DRAFT_READY', 'PENDING_APPROVAL', 'APPROVED', 'SENT', 'WAITING_FOR_CUSTOMER', 'CUSTOMER_REPLIED', 'RESOLVED', 'NEEDS_HUMAN_REVIEW', 'ESCALATED', 'FAILED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AppointmentLifecycleStatus" AS ENUM ('REQUESTED', 'PENDING_REVIEW', 'PROPOSED', 'CONFIRMED', 'RESCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "FollowUpTaskStatus" AS ENUM ('SCHEDULED', 'SUGGESTED', 'PENDING_APPROVAL', 'EXECUTED', 'STOPPED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AcquisitionProcessingStatus" AS ENUM ('STORED', 'PROCESSING', 'PROCESSED', 'NEEDS_MANUAL_REVIEW', 'DUPLICATE', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AutomationTriggerType" ADD VALUE 'NEW_LEAD';
ALTER TYPE "AutomationTriggerType" ADD VALUE 'APPOINTMENT_REQUEST';
ALTER TYPE "AutomationTriggerType" ADD VALUE 'CUSTOMER_REPLY';
ALTER TYPE "AutomationTriggerType" ADD VALUE 'QUOTATION_SENT';

-- AlterTable
ALTER TABLE "ai_agents" ADD COLUMN     "action_permissions_json" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "autonomy_level" "AiAutonomyLevel" NOT NULL DEFAULT 'LEVEL_2_SUPERVISED',
ADD COLUMN     "channel_permissions_json" JSONB NOT NULL DEFAULT '["EMAIL","WHATSAPP","CRM","INTERNAL"]';

-- AlterTable
ALTER TABLE "automation_workflows" ADD COLUMN     "approval_role_code" TEXT,
ADD COLUMN     "is_test_mode" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "email_threads" ADD COLUMN     "assigned_employee_id" UUID,
ADD COLUMN     "lifecycle_status" "EmailLifecycleStatus" NOT NULL DEFAULT 'RECEIVED',
ADD COLUMN     "related_opportunity_id" UUID,
ADD COLUMN     "related_programme_id" UUID;

-- AlterTable
ALTER TABLE "opportunities" ADD COLUMN     "escalation_level" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "follow_up_pause_reason" TEXT,
ADD COLUMN     "follow_up_paused" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "last_interaction_at" TIMESTAMP(3),
ADD COLUMN     "lifecycle_stage_code" TEXT NOT NULL DEFAULT 'QUALIFIED',
ADD COLUMN     "next_action" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "next_action_at" TIMESTAMP(3),
ADD COLUMN     "priority" "PriorityLevel" NOT NULL DEFAULT 'MEDIUM';

-- CreateTable
CREATE TABLE "customer_identities" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "identity_type" TEXT NOT NULL DEFAULT 'CORPORATE',
    "customer_id" UUID,
    "company_id" UUID,
    "primary_contact_id" UUID,
    "assigned_employee_id" UUID,
    "display_name" TEXT NOT NULL,
    "primary_email" TEXT,
    "primary_phone" TEXT,
    "emails_json" JSONB NOT NULL DEFAULT '[]',
    "phones_json" JSONB NOT NULL DEFAULT '[]',
    "channels_json" JSONB NOT NULL DEFAULT '[]',
    "lifecycle_stage" TEXT NOT NULL DEFAULT 'NEW_CONTACT',
    "pipeline_code" TEXT NOT NULL DEFAULT 'COMMERCIAL_LEADS',
    "is_marketing_only" BOOLEAN NOT NULL DEFAULT false,
    "do_not_contact" BOOLEAN NOT NULL DEFAULT false,
    "human_takeover_active" BOOLEAN NOT NULL DEFAULT false,
    "last_interaction_at" TIMESTAMP(3),
    "next_action_text" TEXT NOT NULL DEFAULT '',
    "next_action_at" TIMESTAMP(3),
    "risk_indicators_json" JSONB NOT NULL DEFAULT '[]',
    "merged_into_identity_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_identity_points" (
    "id" UUID NOT NULL,
    "identity_id" UUID NOT NULL,
    "point_type" TEXT NOT NULL,
    "raw_value" TEXT NOT NULL,
    "normalized_value" TEXT NOT NULL,
    "is_verified" BOOLEAN NOT NULL DEFAULT false,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "channel" TEXT NOT NULL DEFAULT 'EMAIL',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_identity_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duplicate_candidates" (
    "id" UUID NOT NULL,
    "source_identity_id" UUID,
    "target_identity_id" UUID,
    "source_lead_id" UUID,
    "target_lead_id" UUID,
    "confidence_score" INTEGER NOT NULL DEFAULT 70,
    "match_reasons_json" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "duplicate_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_interests" (
    "id" UUID NOT NULL,
    "identity_id" UUID,
    "contact_id" UUID,
    "lead_id" UUID,
    "interest_type" TEXT NOT NULL DEFAULT 'TRAINING_CATEGORY',
    "option_code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "category_id" UUID,
    "programme_id" UUID,
    "source_channel" TEXT NOT NULL DEFAULT 'WEBSITE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_interests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" UUID NOT NULL,
    "identity_id" UUID,
    "contact_id" UUID,
    "email" TEXT,
    "phone" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'EMAIL',
    "purpose" TEXT NOT NULL DEFAULT 'MARKETING_EMAIL',
    "granted" BOOLEAN NOT NULL DEFAULT true,
    "privacy_policy_version" TEXT NOT NULL DEFAULT 'v2026.1-CNDP-09-08',
    "source_url" TEXT,
    "ip_address" TEXT,
    "consented_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acquisition_events" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "source_code" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "form_type" TEXT,
    "campaign_name" TEXT,
    "utm_params_json" JSONB NOT NULL DEFAULT '{}',
    "source_url" TEXT,
    "external_reference" TEXT,
    "identity_id" UUID,
    "contact_id" UUID,
    "lead_id" UUID,
    "customer_id" UUID,
    "original_message" TEXT NOT NULL DEFAULT '',
    "raw_payload_json" JSONB NOT NULL DEFAULT '{}',
    "consent_granted" BOOLEAN NOT NULL DEFAULT false,
    "captcha_verified" BOOLEAN NOT NULL DEFAULT false,
    "processing_status" "AcquisitionProcessingStatus" NOT NULL DEFAULT 'STORED',
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "acquisition_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_accounts" (
    "id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "account_key" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "address_or_phone" TEXT NOT NULL,
    "connection_state" "IntegrationConnectionState" NOT NULL DEFAULT 'CONFIGURATION_INCOMPLETE',
    "config_json" JSONB NOT NULL DEFAULT '{}',
    "last_synced_at" TIMESTAMP(3),
    "last_error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "communication_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_threads" (
    "id" UUID NOT NULL,
    "communication_account_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "external_thread_key" TEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "email_lifecycle_status" "EmailLifecycleStatus",
    "identity_id" UUID,
    "customer_id" UUID,
    "contact_id" UUID,
    "lead_id" UUID,
    "related_opportunity_id" UUID,
    "related_programme_id" UUID,
    "related_session_id" UUID,
    "related_task_id" UUID,
    "assigned_employee_id" UUID,
    "email_thread_id" UUID,
    "whatsapp_conversation_id" UUID,
    "ai_intent" TEXT,
    "ai_urgency" "PriorityLevel" NOT NULL DEFAULT 'MEDIUM',
    "ai_summary" TEXT,
    "ai_suggested_action" TEXT,
    "unread_count" INTEGER NOT NULL DEFAULT 0,
    "is_answered" BOOLEAN NOT NULL DEFAULT false,
    "first_inbound_at" TIMESTAMP(3),
    "first_responded_at" TIMESTAMP(3),
    "last_message_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "communication_threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_messages" (
    "id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "external_message_id" TEXT,
    "channel" TEXT NOT NULL,
    "direction" "MessageDirection" NOT NULL,
    "sender_address" TEXT NOT NULL,
    "sender_name" TEXT,
    "recipient_address" TEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT '',
    "content_text" TEXT NOT NULL DEFAULT '',
    "content_html" TEXT NOT NULL DEFAULT '',
    "delivery_status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMP(3),
    "ai_classification_json" JSONB NOT NULL DEFAULT '{}',
    "approval_status" "ApprovalStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "assigned_employee_id" UUID,
    "related_opportunity_id" UUID,
    "related_training_id" UUID,
    "related_task_id" UUID,
    "provider_confirmed_at" TIMESTAMP(3),
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "communication_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_attachments" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "document_id" UUID,
    "filename" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL DEFAULT 0,
    "storage_path" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_activities" (
    "id" UUID NOT NULL,
    "identity_id" UUID,
    "customer_id" UUID,
    "activity_type" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'CRM',
    "summary" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "actor_user_id" UUID,
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_timeline_events" (
    "id" UUID NOT NULL,
    "identity_id" UUID,
    "customer_id" UUID,
    "lead_id" UUID,
    "opportunity_id" UUID,
    "event_category" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "actor_user_id" UUID,
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_timeline_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_requests" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "identity_id" UUID,
    "customer_id" UUID,
    "contact_id" UUID,
    "lead_id" UUID,
    "acquisition_event_id" UUID,
    "company_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "customer_message" TEXT NOT NULL,
    "requested_type" TEXT NOT NULL DEFAULT 'TRAINING',
    "preferred_date" TIMESTAMP(3),
    "ai_service_type" TEXT,
    "ai_summary" TEXT,
    "matched_category_id" UUID,
    "matched_programme_id" UUID,
    "assigned_employee_id" UUID,
    "proposed_message" TEXT NOT NULL DEFAULT '',
    "status" "AppointmentLifecycleStatus" NOT NULL DEFAULT 'REQUESTED',
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "appointment_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "request_id" UUID,
    "identity_id" UUID,
    "customer_id" UUID,
    "contact_id" UUID,
    "lead_id" UUID,
    "opportunity_id" UUID,
    "organizer_id" UUID,
    "title" TEXT NOT NULL,
    "appointment_type" TEXT NOT NULL DEFAULT 'TRAINING_DISCOVERY',
    "status" "AppointmentLifecycleStatus" NOT NULL DEFAULT 'PROPOSED',
    "proposed_slots_json" JSONB NOT NULL DEFAULT '[]',
    "scheduled_start_at" TIMESTAMP(3),
    "scheduled_end_at" TIMESTAMP(3),
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Casablanca',
    "location_or_link" TEXT NOT NULL DEFAULT 'Visioconference Microsoft Teams / Casablanca',
    "calendar_external_id" TEXT,
    "confirmed_at" TIMESTAMP(3),
    "reminder_sent_at" TIMESTAMP(3),
    "meeting_notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_up_rules" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "pipeline_scope" TEXT NOT NULL DEFAULT 'COMMERCIAL_LEADS',
    "channel" TEXT NOT NULL DEFAULT 'EMAIL',
    "steps_json" JSONB NOT NULL DEFAULT '[]',
    "stop_conditions_json" JSONB NOT NULL DEFAULT '["CUSTOMER_REPLIED","CUSTOMER_DECLINED","DO_NOT_CONTACT","OPPORTUNITY_WON","OPPORTUNITY_LOST","HUMAN_TAKEOVER"]',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "follow_up_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_up_tasks" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "rule_id" UUID,
    "identity_id" UUID,
    "opportunity_id" UUID,
    "lead_id" UUID,
    "customer_id" UUID,
    "quotation_id" UUID,
    "assigned_employee_id" UUID,
    "step_index" INTEGER NOT NULL DEFAULT 0,
    "day_offset" INTEGER NOT NULL DEFAULT 0,
    "channel" TEXT NOT NULL DEFAULT 'EMAIL',
    "priority" "PriorityLevel" NOT NULL DEFAULT 'MEDIUM',
    "escalation_level" INTEGER NOT NULL DEFAULT 0,
    "title" TEXT NOT NULL,
    "ai_suggested_message" TEXT NOT NULL DEFAULT '',
    "status" "FollowUpTaskStatus" NOT NULL DEFAULT 'SCHEDULED',
    "stop_reason" TEXT,
    "scheduled_for" TIMESTAMP(3) NOT NULL,
    "executed_at" TIMESTAMP(3),
    "stopped_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "follow_up_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_events" (
    "id" UUID NOT NULL,
    "event_key" TEXT NOT NULL,
    "trigger_type" "AutomationTriggerType" NOT NULL,
    "source_module" TEXT NOT NULL DEFAULT 'LIFECYCLE',
    "payload_json" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'STORED',
    "lock_owner" TEXT,
    "locked_until" TIMESTAMP(3),
    "replayed_count" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "processed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_approvals" (
    "id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "agent_slug" TEXT NOT NULL,
    "autonomy_level" "AiAutonomyLevel" NOT NULL DEFAULT 'LEVEL_2_SUPERVISED',
    "action_type" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'EMAIL',
    "sensitivity_reason" TEXT NOT NULL,
    "proposed_payload_json" JSONB NOT NULL DEFAULT '{}',
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMP(3),
    "review_notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_assignments" (
    "id" UUID NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "identity_id" UUID,
    "employee_user_id" UUID NOT NULL,
    "assigned_by_user_id" UUID,
    "assignment_role" TEXT NOT NULL DEFAULT 'PRIMARY_OWNER',
    "reason" TEXT NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unassigned_at" TIMESTAMP(3),

    CONSTRAINT "employee_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_preferences" (
    "id" UUID NOT NULL,
    "identity_id" UUID,
    "customer_id" UUID,
    "preferred_language" "LanguageCode" NOT NULL DEFAULT 'FR',
    "preferred_channel" TEXT NOT NULL DEFAULT 'EMAIL',
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Casablanca',
    "preferred_hours" TEXT NOT NULL DEFAULT '09:00-18:00',
    "do_not_contact_commercial" BOOLEAN NOT NULL DEFAULT false,
    "do_not_contact_marketing" BOOLEAN NOT NULL DEFAULT false,
    "transactional_allowed" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppression_records" (
    "id" UUID NOT NULL,
    "identity_id" UUID,
    "contact_id" UUID,
    "email" TEXT,
    "phone" TEXT,
    "scope" TEXT NOT NULL DEFAULT 'MARKETING_ONLY',
    "reason" TEXT NOT NULL,
    "source_channel" TEXT NOT NULL DEFAULT 'UNSUBSCRIBE_LINK',
    "transactional_exempt" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "suppression_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_identities_reference_key" ON "customer_identities"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "customer_identities_customer_id_key" ON "customer_identities"("customer_id");

-- CreateIndex
CREATE INDEX "customer_identities_primary_email_idx" ON "customer_identities"("primary_email");

-- CreateIndex
CREATE INDEX "customer_identities_primary_phone_idx" ON "customer_identities"("primary_phone");

-- CreateIndex
CREATE INDEX "customer_identities_lifecycle_stage_is_marketing_only_idx" ON "customer_identities"("lifecycle_stage", "is_marketing_only");

-- CreateIndex
CREATE INDEX "customer_identities_assigned_employee_id_idx" ON "customer_identities"("assigned_employee_id");

-- CreateIndex
CREATE INDEX "customer_identities_next_action_at_idx" ON "customer_identities"("next_action_at");

-- CreateIndex
CREATE INDEX "customer_identity_points_identity_id_idx" ON "customer_identity_points"("identity_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_identity_points_point_type_normalized_value_key" ON "customer_identity_points"("point_type", "normalized_value");

-- CreateIndex
CREATE INDEX "duplicate_candidates_status_created_at_idx" ON "duplicate_candidates"("status", "created_at");

-- CreateIndex
CREATE INDEX "duplicate_candidates_source_identity_id_idx" ON "duplicate_candidates"("source_identity_id");

-- CreateIndex
CREATE INDEX "duplicate_candidates_target_identity_id_idx" ON "duplicate_candidates"("target_identity_id");

-- CreateIndex
CREATE INDEX "lead_interests_identity_id_idx" ON "lead_interests"("identity_id");

-- CreateIndex
CREATE INDEX "lead_interests_contact_id_idx" ON "lead_interests"("contact_id");

-- CreateIndex
CREATE INDEX "lead_interests_lead_id_idx" ON "lead_interests"("lead_id");

-- CreateIndex
CREATE INDEX "lead_interests_category_id_idx" ON "lead_interests"("category_id");

-- CreateIndex
CREATE INDEX "consent_records_identity_id_purpose_idx" ON "consent_records"("identity_id", "purpose");

-- CreateIndex
CREATE INDEX "consent_records_contact_id_purpose_idx" ON "consent_records"("contact_id", "purpose");

-- CreateIndex
CREATE INDEX "consent_records_email_idx" ON "consent_records"("email");

-- CreateIndex
CREATE UNIQUE INDEX "acquisition_events_reference_key" ON "acquisition_events"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "acquisition_events_idempotency_key_key" ON "acquisition_events"("idempotency_key");

-- CreateIndex
CREATE INDEX "acquisition_events_processing_status_submitted_at_idx" ON "acquisition_events"("processing_status", "submitted_at");

-- CreateIndex
CREATE INDEX "acquisition_events_channel_source_code_idx" ON "acquisition_events"("channel", "source_code");

-- CreateIndex
CREATE INDEX "acquisition_events_identity_id_idx" ON "acquisition_events"("identity_id");

-- CreateIndex
CREATE UNIQUE INDEX "communication_accounts_account_key_key" ON "communication_accounts"("account_key");

-- CreateIndex
CREATE INDEX "communication_accounts_channel_connection_state_idx" ON "communication_accounts"("channel", "connection_state");

-- CreateIndex
CREATE INDEX "communication_threads_identity_id_last_message_at_idx" ON "communication_threads"("identity_id", "last_message_at");

-- CreateIndex
CREATE INDEX "communication_threads_channel_is_answered_last_message_at_idx" ON "communication_threads"("channel", "is_answered", "last_message_at");

-- CreateIndex
CREATE INDEX "communication_threads_status_idx" ON "communication_threads"("status");

-- CreateIndex
CREATE UNIQUE INDEX "communication_threads_communication_account_id_external_thr_key" ON "communication_threads"("communication_account_id", "external_thread_key");

-- CreateIndex
CREATE UNIQUE INDEX "communication_messages_external_message_id_key" ON "communication_messages"("external_message_id");

-- CreateIndex
CREATE INDEX "communication_messages_thread_id_occurred_at_idx" ON "communication_messages"("thread_id", "occurred_at");

-- CreateIndex
CREATE INDEX "communication_messages_channel_direction_occurred_at_idx" ON "communication_messages"("channel", "direction", "occurred_at");

-- CreateIndex
CREATE INDEX "message_attachments_message_id_idx" ON "message_attachments"("message_id");

-- CreateIndex
CREATE INDEX "customer_activities_identity_id_occurred_at_idx" ON "customer_activities"("identity_id", "occurred_at");

-- CreateIndex
CREATE INDEX "customer_activities_customer_id_occurred_at_idx" ON "customer_activities"("customer_id", "occurred_at");

-- CreateIndex
CREATE INDEX "customer_timeline_events_identity_id_occurred_at_idx" ON "customer_timeline_events"("identity_id", "occurred_at");

-- CreateIndex
CREATE INDEX "customer_timeline_events_customer_id_occurred_at_idx" ON "customer_timeline_events"("customer_id", "occurred_at");

-- CreateIndex
CREATE INDEX "customer_timeline_events_lead_id_occurred_at_idx" ON "customer_timeline_events"("lead_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "appointment_requests_reference_key" ON "appointment_requests"("reference");

-- CreateIndex
CREATE INDEX "appointment_requests_status_submitted_at_idx" ON "appointment_requests"("status", "submitted_at");

-- CreateIndex
CREATE INDEX "appointment_requests_identity_id_idx" ON "appointment_requests"("identity_id");

-- CreateIndex
CREATE INDEX "appointment_requests_assigned_employee_id_idx" ON "appointment_requests"("assigned_employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "appointments_reference_key" ON "appointments"("reference");

-- CreateIndex
CREATE INDEX "appointments_status_scheduled_start_at_idx" ON "appointments"("status", "scheduled_start_at");

-- CreateIndex
CREATE INDEX "appointments_organizer_id_scheduled_start_at_idx" ON "appointments"("organizer_id", "scheduled_start_at");

-- CreateIndex
CREATE INDEX "appointments_customer_id_idx" ON "appointments"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "follow_up_rules_code_key" ON "follow_up_rules"("code");

-- CreateIndex
CREATE INDEX "follow_up_rules_pipeline_scope_is_active_idx" ON "follow_up_rules"("pipeline_scope", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "follow_up_tasks_reference_key" ON "follow_up_tasks"("reference");

-- CreateIndex
CREATE INDEX "follow_up_tasks_status_scheduled_for_idx" ON "follow_up_tasks"("status", "scheduled_for");

-- CreateIndex
CREATE INDEX "follow_up_tasks_identity_id_status_idx" ON "follow_up_tasks"("identity_id", "status");

-- CreateIndex
CREATE INDEX "follow_up_tasks_opportunity_id_status_idx" ON "follow_up_tasks"("opportunity_id", "status");

-- CreateIndex
CREATE INDEX "follow_up_tasks_lead_id_status_idx" ON "follow_up_tasks"("lead_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "automation_events_event_key_key" ON "automation_events"("event_key");

-- CreateIndex
CREATE INDEX "automation_events_trigger_type_status_created_at_idx" ON "automation_events"("trigger_type", "status", "created_at");

-- CreateIndex
CREATE INDEX "ai_approvals_status_created_at_idx" ON "ai_approvals"("status", "created_at");

-- CreateIndex
CREATE INDEX "ai_approvals_execution_id_idx" ON "ai_approvals"("execution_id");

-- CreateIndex
CREATE INDEX "employee_assignments_entity_type_entity_id_is_active_idx" ON "employee_assignments"("entity_type", "entity_id", "is_active");

-- CreateIndex
CREATE INDEX "employee_assignments_employee_user_id_is_active_idx" ON "employee_assignments"("employee_user_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "customer_preferences_identity_id_key" ON "customer_preferences"("identity_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_preferences_customer_id_key" ON "customer_preferences"("customer_id");

-- CreateIndex
CREATE INDEX "suppression_records_email_is_active_idx" ON "suppression_records"("email", "is_active");

-- CreateIndex
CREATE INDEX "suppression_records_phone_is_active_idx" ON "suppression_records"("phone", "is_active");

-- CreateIndex
CREATE INDEX "suppression_records_identity_id_is_active_idx" ON "suppression_records"("identity_id", "is_active");

-- CreateIndex
CREATE INDEX "opportunities_next_action_at_idx" ON "opportunities"("next_action_at");

-- AddForeignKey
ALTER TABLE "customer_identities" ADD CONSTRAINT "customer_identities_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_identities" ADD CONSTRAINT "customer_identities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_identities" ADD CONSTRAINT "customer_identities_primary_contact_id_fkey" FOREIGN KEY ("primary_contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_identities" ADD CONSTRAINT "customer_identities_assigned_employee_id_fkey" FOREIGN KEY ("assigned_employee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_identities" ADD CONSTRAINT "customer_identities_merged_into_identity_id_fkey" FOREIGN KEY ("merged_into_identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_identity_points" ADD CONSTRAINT "customer_identity_points_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duplicate_candidates" ADD CONSTRAINT "duplicate_candidates_source_identity_id_fkey" FOREIGN KEY ("source_identity_id") REFERENCES "customer_identities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duplicate_candidates" ADD CONSTRAINT "duplicate_candidates_target_identity_id_fkey" FOREIGN KEY ("target_identity_id") REFERENCES "customer_identities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_interests" ADD CONSTRAINT "lead_interests_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_interests" ADD CONSTRAINT "lead_interests_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_interests" ADD CONSTRAINT "lead_interests_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_interests" ADD CONSTRAINT "lead_interests_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "training_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_interests" ADD CONSTRAINT "lead_interests_programme_id_fkey" FOREIGN KEY ("programme_id") REFERENCES "training_programmes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acquisition_events" ADD CONSTRAINT "acquisition_events_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acquisition_events" ADD CONSTRAINT "acquisition_events_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acquisition_events" ADD CONSTRAINT "acquisition_events_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_threads" ADD CONSTRAINT "communication_threads_communication_account_id_fkey" FOREIGN KEY ("communication_account_id") REFERENCES "communication_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_threads" ADD CONSTRAINT "communication_threads_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_threads" ADD CONSTRAINT "communication_threads_related_opportunity_id_fkey" FOREIGN KEY ("related_opportunity_id") REFERENCES "opportunities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_messages" ADD CONSTRAINT "communication_messages_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "communication_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_attachments" ADD CONSTRAINT "message_attachments_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "communication_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_activities" ADD CONSTRAINT "customer_activities_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_activities" ADD CONSTRAINT "customer_activities_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_timeline_events" ADD CONSTRAINT "customer_timeline_events_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_timeline_events" ADD CONSTRAINT "customer_timeline_events_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_timeline_events" ADD CONSTRAINT "customer_timeline_events_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_timeline_events" ADD CONSTRAINT "customer_timeline_events_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_requests" ADD CONSTRAINT "appointment_requests_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_requests" ADD CONSTRAINT "appointment_requests_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_requests" ADD CONSTRAINT "appointment_requests_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_requests" ADD CONSTRAINT "appointment_requests_assigned_employee_id_fkey" FOREIGN KEY ("assigned_employee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "appointment_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_organizer_id_fkey" FOREIGN KEY ("organizer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "follow_up_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_assigned_employee_id_fkey" FOREIGN KEY ("assigned_employee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_approvals" ADD CONSTRAINT "ai_approvals_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "ai_agent_executions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_approvals" ADD CONSTRAINT "ai_approvals_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_assignments" ADD CONSTRAINT "employee_assignments_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_assignments" ADD CONSTRAINT "employee_assignments_employee_user_id_fkey" FOREIGN KEY ("employee_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_preferences" ADD CONSTRAINT "customer_preferences_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_preferences" ADD CONSTRAINT "customer_preferences_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suppression_records" ADD CONSTRAINT "suppression_records_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suppression_records" ADD CONSTRAINT "suppression_records_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

