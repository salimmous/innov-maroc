-- AlterEnum
ALTER TYPE "AutomationExecutionStatus" ADD VALUE 'REJECTED';

-- AlterTable
ALTER TABLE "automation_executions" ADD COLUMN     "correlation_id" TEXT,
ADD COLUMN     "definition_snapshot_json" JSONB,
ADD COLUMN     "execution_depth" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lock_owner" TEXT,
ADD COLUMN     "locked_until" TIMESTAMP(3),
ADD COLUMN     "rejected_at" TIMESTAMP(3),
ADD COLUMN     "rejected_by_id" UUID,
ADD COLUMN     "rejection_reason" TEXT,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "workflow_version" INTEGER;

-- AlterTable
ALTER TABLE "data_privacy_requests" ADD COLUMN     "subject_hash" TEXT;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "refund_reason" TEXT,
ADD COLUMN     "refunded_amount_mad" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "refunded_at" TIMESTAMP(3),
ADD COLUMN     "refunded_by_id" UUID;

-- AlterTable
ALTER TABLE "suppression_entries" ADD COLUMN     "email_hash" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "mfa_last_used_step" INTEGER,
ADD COLUMN     "password_changed_at" TIMESTAMP(3),
ADD COLUMN     "token_version" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "automation_workflow_versions" (
    "id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "definition_json" JSONB NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_workflow_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_counters" (
    "prefix" TEXT NOT NULL,
    "current_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_counters_pkey" PRIMARY KEY ("prefix")
);

-- CreateIndex
CREATE INDEX "automation_workflow_versions_workflow_id_created_at_idx" ON "automation_workflow_versions"("workflow_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "automation_workflow_versions_workflow_id_version_key" ON "automation_workflow_versions"("workflow_id", "version");

-- CreateIndex
CREATE INDEX "activities_type_occurred_at_idx" ON "activities"("type", "occurred_at");

-- CreateIndex
CREATE INDEX "automation_executions_status_locked_until_idx" ON "automation_executions"("status", "locked_until");

-- CreateIndex
CREATE INDEX "automation_executions_correlation_id_idx" ON "automation_executions"("correlation_id");

-- CreateIndex
CREATE INDEX "campaign_recipients_contact_id_idx" ON "campaign_recipients"("contact_id");

-- CreateIndex
CREATE INDEX "campaign_recipients_email_idx" ON "campaign_recipients"("email");

-- CreateIndex
CREATE INDEX "certificates_participant_id_idx" ON "certificates"("participant_id");

-- CreateIndex
CREATE INDEX "data_privacy_requests_subject_hash_idx" ON "data_privacy_requests"("subject_hash");

-- CreateIndex
CREATE INDEX "documents_session_id_idx" ON "documents"("session_id");

-- CreateIndex
CREATE INDEX "documents_lead_id_idx" ON "documents"("lead_id");

-- CreateIndex
CREATE INDEX "documents_quotation_id_idx" ON "documents"("quotation_id");

-- CreateIndex
CREATE INDEX "documents_invoice_id_idx" ON "documents"("invoice_id");

-- CreateIndex
CREATE INDEX "invoices_parent_invoice_id_idx" ON "invoices"("parent_invoice_id");

-- CreateIndex
CREATE INDEX "invoices_related_session_id_idx" ON "invoices"("related_session_id");

-- CreateIndex
CREATE INDEX "invoices_company_id_idx" ON "invoices"("company_id");

-- CreateIndex
CREATE INDEX "invoices_invoice_type_status_idx" ON "invoices"("invoice_type", "status");

-- CreateIndex
CREATE INDEX "leads_customer_id_idx" ON "leads"("customer_id");

-- CreateIndex
CREATE INDEX "leads_pipeline_id_stage_id_idx" ON "leads"("pipeline_id", "stage_id");

-- CreateIndex
CREATE INDEX "leads_merged_into_id_idx" ON "leads"("merged_into_id");

-- CreateIndex
CREATE INDEX "support_tickets_identity_id_idx" ON "support_tickets"("identity_id");

-- CreateIndex
CREATE UNIQUE INDEX "suppression_entries_email_hash_key" ON "suppression_entries"("email_hash");

-- AddForeignKey
ALTER TABLE "automation_workflow_versions" ADD CONSTRAINT "automation_workflow_versions_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "automation_workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_executions" ADD CONSTRAINT "automation_executions_rejected_by_id_fkey" FOREIGN KEY ("rejected_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

