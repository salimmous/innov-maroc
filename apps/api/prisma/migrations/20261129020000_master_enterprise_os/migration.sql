-- CreateEnum
CREATE TYPE "SupportTicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('DRAFT', 'PENDING_SIGNATURE', 'ACTIVE', 'COMPLETED', 'TERMINATED');

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EmployeeAttendanceState" AS ENUM ('PRESENT', 'REMOTE', 'LEAVE', 'ABSENT', 'MISSION');

-- CreateEnum
CREATE TYPE "InternalApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "AutomationExecutionStatus" ADD VALUE 'CANCELLED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AutomationTriggerType" ADD VALUE 'APPOINTMENT_CONFIRMED';
ALTER TYPE "AutomationTriggerType" ADD VALUE 'SUPPORT_TICKET_CREATED';
ALTER TYPE "AutomationTriggerType" ADD VALUE 'CONTRACT_EXPIRING';

-- AlterTable
ALTER TABLE "ai_agents" ADD COLUMN     "is_paused" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "paused_reason" TEXT;

-- AlterTable
ALTER TABLE "automation_workflows" ADD COLUMN     "branches_json" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "escalation_config_json" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "email_accounts" ADD COLUMN     "department_id" UUID,
ADD COLUMN     "mailbox_type" TEXT NOT NULL DEFAULT 'SHARED';

-- AlterTable
ALTER TABLE "email_messages" ADD COLUMN     "categories_json" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "folder" TEXT NOT NULL DEFAULT 'INBOX';

-- AlterTable
ALTER TABLE "email_threads" ADD COLUMN     "categories_json" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "folder" TEXT NOT NULL DEFAULT 'INBOX';

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "project_id" UUID;

-- AlterTable
ALTER TABLE "whatsapp_conversations" ADD COLUMN     "human_takeover" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "opt_in_granted" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "support_tickets" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "customer_id" UUID,
    "identity_id" UUID,
    "contact_id" UUID,
    "company_id" UUID,
    "session_id" UUID,
    "subject" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "priority" "PriorityLevel" NOT NULL DEFAULT 'MEDIUM',
    "status" "SupportTicketStatus" NOT NULL DEFAULT 'OPEN',
    "source_channel" TEXT NOT NULL DEFAULT 'PORTAL',
    "assigned_employee_id" UUID,
    "ai_summary" TEXT,
    "ai_suggested_reply" TEXT,
    "sla_due_at" TIMESTAMP(3),
    "first_responded_at" TIMESTAMP(3),
    "resolved_at" TIMESTAMP(3),
    "satisfaction_rating" INTEGER,
    "satisfaction_comment" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_ticket_messages" (
    "id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "author_user_id" UUID,
    "portal_contact_email" TEXT,
    "sender_type" TEXT NOT NULL DEFAULT 'EMPLOYEE',
    "content" TEXT NOT NULL,
    "is_internal" BOOLEAN NOT NULL DEFAULT false,
    "attachments_json" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_ticket_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_access_tokens" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "contact_id" UUID,
    "email" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT 'Acces Portail Client B2B',
    "scopes_json" JSONB NOT NULL DEFAULT '["COMPANY_READ","QUOTATIONS_READ","INVOICES_READ","PAYMENTS_READ","REGISTRATIONS_READ","DOCUMENTS_READ","CERTIFICATES_READ","APPOINTMENTS_REQUEST","SUPPORT_TICKETS","PROFILE_UPDATE"]',
    "issued_by_user_id" UUID,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "last_accessed_at" TIMESTAMP(3),
    "last_ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_access_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contracts" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "customer_id" UUID NOT NULL,
    "company_id" UUID,
    "opportunity_id" UUID,
    "quotation_id" UUID,
    "session_id" UUID,
    "document_id" UUID,
    "contract_type" TEXT NOT NULL DEFAULT 'CORPORATE_TRAINING',
    "title" TEXT NOT NULL,
    "value_ht_mad" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tax_rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 20,
    "total_ttc_mad" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" "ContractStatus" NOT NULL DEFAULT 'DRAFT',
    "start_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "end_date" TIMESTAMP(3),
    "signed_at" TIMESTAMP(3),
    "signed_by_name" TEXT,
    "owner_id" UUID,
    "notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "department_id" UUID,
    "owner_id" UUID,
    "customer_id" UUID,
    "status" "ProjectStatus" NOT NULL DEFAULT 'ACTIVE',
    "priority" "PriorityLevel" NOT NULL DEFAULT 'MEDIUM',
    "start_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_date" TIMESTAMP(3),
    "budget_mad" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "progress_percent" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_attendance" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "work_date" TIMESTAMP(3) NOT NULL,
    "status" "EmployeeAttendanceState" NOT NULL DEFAULT 'PRESENT',
    "check_in_at" TIMESTAMP(3),
    "check_out_at" TIMESTAMP(3),
    "hours_worked" DECIMAL(4,1) NOT NULL DEFAULT 8.0,
    "notes" TEXT NOT NULL DEFAULT '',
    "recorded_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "internal_approval_requests" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "requester_id" UUID NOT NULL,
    "approver_id" UUID,
    "department_id" UUID,
    "category" TEXT NOT NULL DEFAULT 'EXPENSE',
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "amount_mad" DECIMAL(12,2),
    "entity_type" TEXT,
    "entity_id" TEXT,
    "status" "InternalApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "decided_at" TIMESTAMP(3),
    "decision_notes" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "internal_approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operational_alert_resolutions" (
    "id" UUID NOT NULL,
    "alert_key" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'HIGH',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolved_by_id" UUID,
    "resolution_notes" TEXT NOT NULL DEFAULT '',
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operational_alert_resolutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_privacy_requests" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "request_type" TEXT NOT NULL,
    "identity_id" UUID,
    "customer_id" UUID,
    "subject_email" TEXT NOT NULL,
    "regulation" TEXT NOT NULL DEFAULT 'MOROCCO_LAW_09_08',
    "reason" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    "requested_by_user_id" UUID,
    "executed_by_user_id" UUID,
    "export_payload_summary_json" JSONB NOT NULL DEFAULT '{}',
    "executed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "data_privacy_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "support_tickets_reference_key" ON "support_tickets"("reference");

-- CreateIndex
CREATE INDEX "support_tickets_customer_id_status_idx" ON "support_tickets"("customer_id", "status");

-- CreateIndex
CREATE INDEX "support_tickets_status_priority_sla_due_at_idx" ON "support_tickets"("status", "priority", "sla_due_at");

-- CreateIndex
CREATE INDEX "support_tickets_assigned_employee_id_status_idx" ON "support_tickets"("assigned_employee_id", "status");

-- CreateIndex
CREATE INDEX "support_ticket_messages_ticket_id_created_at_idx" ON "support_ticket_messages"("ticket_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "portal_access_tokens_token_hash_key" ON "portal_access_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "portal_access_tokens_customer_id_revoked_at_idx" ON "portal_access_tokens"("customer_id", "revoked_at");

-- CreateIndex
CREATE INDEX "portal_access_tokens_email_idx" ON "portal_access_tokens"("email");

-- CreateIndex
CREATE UNIQUE INDEX "contracts_reference_key" ON "contracts"("reference");

-- CreateIndex
CREATE INDEX "contracts_customer_id_status_idx" ON "contracts"("customer_id", "status");

-- CreateIndex
CREATE INDEX "contracts_status_end_date_idx" ON "contracts"("status", "end_date");

-- CreateIndex
CREATE UNIQUE INDEX "projects_code_key" ON "projects"("code");

-- CreateIndex
CREATE INDEX "projects_department_id_status_idx" ON "projects"("department_id", "status");

-- CreateIndex
CREATE INDEX "projects_owner_id_status_idx" ON "projects"("owner_id", "status");

-- CreateIndex
CREATE INDEX "employee_attendance_work_date_status_idx" ON "employee_attendance"("work_date", "status");

-- CreateIndex
CREATE UNIQUE INDEX "employee_attendance_employee_id_work_date_key" ON "employee_attendance"("employee_id", "work_date");

-- CreateIndex
CREATE UNIQUE INDEX "internal_approval_requests_reference_key" ON "internal_approval_requests"("reference");

-- CreateIndex
CREATE INDEX "internal_approval_requests_status_created_at_idx" ON "internal_approval_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "internal_approval_requests_requester_id_idx" ON "internal_approval_requests"("requester_id");

-- CreateIndex
CREATE UNIQUE INDEX "operational_alert_resolutions_alert_key_key" ON "operational_alert_resolutions"("alert_key");

-- CreateIndex
CREATE INDEX "operational_alert_resolutions_status_bucket_idx" ON "operational_alert_resolutions"("status", "bucket");

-- CreateIndex
CREATE UNIQUE INDEX "data_privacy_requests_reference_key" ON "data_privacy_requests"("reference");

-- CreateIndex
CREATE INDEX "data_privacy_requests_status_created_at_idx" ON "data_privacy_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "data_privacy_requests_subject_email_idx" ON "data_privacy_requests"("subject_email");

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_assigned_employee_id_fkey" FOREIGN KEY ("assigned_employee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_ticket_messages" ADD CONSTRAINT "support_ticket_messages_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_ticket_messages" ADD CONSTRAINT "support_ticket_messages_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_access_tokens" ADD CONSTRAINT "portal_access_tokens_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_access_tokens" ADD CONSTRAINT "portal_access_tokens_issued_by_user_id_fkey" FOREIGN KEY ("issued_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_attendance" ADD CONSTRAINT "employee_attendance_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "internal_approval_requests" ADD CONSTRAINT "internal_approval_requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "internal_approval_requests" ADD CONSTRAINT "internal_approval_requests_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "internal_approval_requests" ADD CONSTRAINT "internal_approval_requests_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_privacy_requests" ADD CONSTRAINT "data_privacy_requests_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_privacy_requests" ADD CONSTRAINT "data_privacy_requests_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

