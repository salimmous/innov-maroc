-- AlterTable
ALTER TABLE "ai_agent_instruction_versions" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ai_agent_skill_bindings" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ai_evaluation_cases" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ai_evaluation_runs" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ai_model_route_policies" ALTER COLUMN "id" DROP DEFAULT,
ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ai_skill_definitions" ALTER COLUMN "id" DROP DEFAULT,
ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ai_skill_versions" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "customer_memory_entries" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "outbox_events" ALTER COLUMN "id" DROP DEFAULT,
ALTER COLUMN "destination" SET DEFAULT 'NATIVE_AUTOMATION',
ALTER COLUMN "updated_at" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "ai_agent_executions_triggered_by_user_id_created_at_idx" ON "ai_agent_executions"("triggered_by_user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_agent_executions_created_at_idx" ON "ai_agent_executions"("created_at");

-- CreateIndex
CREATE INDEX "invoices_quotation_id_idx" ON "invoices"("quotation_id");

-- CreateIndex
CREATE INDEX "invoices_assigned_employee_id_idx" ON "invoices"("assigned_employee_id");

-- CreateIndex
CREATE INDEX "invoices_deleted_at_idx" ON "invoices"("deleted_at");

-- CreateIndex
CREATE INDEX "leads_stage_id_idx" ON "leads"("stage_id");

-- CreateIndex
CREATE INDEX "leads_company_id_idx" ON "leads"("company_id");

-- CreateIndex
CREATE INDEX "leads_contact_id_idx" ON "leads"("contact_id");

-- CreateIndex
CREATE INDEX "opportunities_lead_id_idx" ON "opportunities"("lead_id");

-- CreateIndex
CREATE INDEX "opportunities_company_id_idx" ON "opportunities"("company_id");

-- CreateIndex
CREATE INDEX "opportunities_stage_id_idx" ON "opportunities"("stage_id");

-- CreateIndex
CREATE INDEX "opportunities_pipeline_id_stage_id_idx" ON "opportunities"("pipeline_id", "stage_id");

-- CreateIndex
CREATE INDEX "outbox_events_destination_status_idx" ON "outbox_events"("destination", "status");

-- CreateIndex
CREATE INDEX "quotations_lead_id_idx" ON "quotations"("lead_id");

-- CreateIndex
CREATE INDEX "quotations_opportunity_id_idx" ON "quotations"("opportunity_id");

-- CreateIndex
CREATE INDEX "quotations_assigned_employee_id_idx" ON "quotations"("assigned_employee_id");

-- CreateIndex
CREATE INDEX "quotations_deleted_at_idx" ON "quotations"("deleted_at");

-- CreateIndex
CREATE INDEX "registrations_participant_id_idx" ON "registrations"("participant_id");

-- CreateIndex
CREATE INDEX "registrations_company_id_idx" ON "registrations"("company_id");

-- CreateIndex
CREATE INDEX "registrations_invoice_id_idx" ON "registrations"("invoice_id");

-- CreateIndex
CREATE INDEX "registrations_lead_id_idx" ON "registrations"("lead_id");

-- Migrate legacy outbox destination label safely without data loss
UPDATE "outbox_events" SET "destination" = 'NATIVE_AUTOMATION' WHERE "destination" = 'N8N_AUTOMATION';
UPDATE "integration_accounts" SET "adapter_key" = 'NATIVE_AUTOMATION', "display_name" = 'Native Workflow & Automation Engine' WHERE "adapter_key" = 'N8N_AUTOMATION' AND NOT EXISTS (SELECT 1 FROM "integration_accounts" WHERE "adapter_key" = 'NATIVE_AUTOMATION');
