-- INNOV MAROC OS - Master Production AI Workforce, Skills Registry, Model Gateway, Customer Memory, 5-Language Evals & Transactional Outbox

ALTER TYPE "LanguageCode" ADD VALUE IF NOT EXISTS 'ES';

ALTER TABLE "ai_agents"
  ADD COLUMN IF NOT EXISTS "mission" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "scope_boundaries_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "max_steps" INTEGER NOT NULL DEFAULT 6,
  ADD COLUMN IF NOT EXISTS "timeout_ms" INTEGER NOT NULL DEFAULT 25000,
  ADD COLUMN IF NOT EXISTS "daily_cost_cap_usd" DECIMAL(10,4) NOT NULL DEFAULT 15.0,
  ADD COLUMN IF NOT EXISTS "denied_tools_json" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "memory_access_policy_json" JSONB NOT NULL DEFAULT '{"readCompanyKnowledge":true,"readCustomerMemory":true,"writeCustomerMemory":false}'::jsonb,
  ADD COLUMN IF NOT EXISTS "input_schema_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "output_schema_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "escalation_rules_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "is_workforce_core" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ai_agent_executions"
  ADD COLUMN IF NOT EXISTS "provider_used" TEXT NOT NULL DEFAULT 'DETERMINISTIC_POLICY_FALLBACK',
  ADD COLUMN IF NOT EXISTS "model_used" TEXT NOT NULL DEFAULT 'deterministic-policy',
  ADD COLUMN IF NOT EXISTS "routing_tier" TEXT NOT NULL DEFAULT 'BALANCED_EXECUTION',
  ADD COLUMN IF NOT EXISTS "fallback_used" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "policy_verdict" TEXT NOT NULL DEFAULT 'ALLOWED',
  ADD COLUMN IF NOT EXISTS "injection_flagged" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "ai_agent_instruction_versions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "agent_id" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "system_prompt" TEXT NOT NULL,
  "change_notes" TEXT NOT NULL DEFAULT '',
  "created_by_user_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_agent_instruction_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ai_agent_instruction_versions_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "ai_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ai_agent_instruction_versions_agent_id_version_key" ON "ai_agent_instruction_versions"("agent_id", "version");
CREATE INDEX IF NOT EXISTS "ai_agent_instruction_versions_agent_id_created_at_idx" ON "ai_agent_instruction_versions"("agent_id", "created_at");

CREATE TABLE IF NOT EXISTS "ai_skill_definitions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'OPERATIONS',
  "description" TEXT NOT NULL,
  "handler_key" TEXT NOT NULL,
  "requires_approval" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "active_version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_skill_definitions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ai_skill_definitions_slug_key" ON "ai_skill_definitions"("slug");
CREATE INDEX IF NOT EXISTS "ai_skill_definitions_category_is_active_idx" ON "ai_skill_definitions"("category", "is_active");

CREATE TABLE IF NOT EXISTS "ai_skill_versions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "skill_id" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "instructions" TEXT NOT NULL DEFAULT '',
  "input_schema_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "output_schema_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "policy_guards_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "changelog" TEXT NOT NULL DEFAULT '',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_skill_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ai_skill_versions_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "ai_skill_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ai_skill_versions_skill_id_version_key" ON "ai_skill_versions"("skill_id", "version");

CREATE TABLE IF NOT EXISTS "ai_agent_skill_bindings" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "agent_id" UUID NOT NULL,
  "skill_id" UUID NOT NULL,
  "pinned_version" INTEGER NOT NULL DEFAULT 1,
  "is_enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_agent_skill_bindings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ai_agent_skill_bindings_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "ai_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ai_agent_skill_bindings_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "ai_skill_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ai_agent_skill_bindings_agent_id_skill_id_key" ON "ai_agent_skill_bindings"("agent_id", "skill_id");

CREATE TABLE IF NOT EXISTS "ai_model_route_policies" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "task_tier" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "primary_provider" TEXT NOT NULL,
  "primary_model" TEXT NOT NULL,
  "fallback_chain_json" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "max_latency_ms" INTEGER NOT NULL DEFAULT 20000,
  "input_cost_per_1k_usd" DECIMAL(10,6) NOT NULL DEFAULT 0.000150,
  "output_cost_per_1k_usd" DECIMAL(10,6) NOT NULL DEFAULT 0.000600,
  "daily_budget_usd" DECIMAL(10,4) NOT NULL DEFAULT 25.0000,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_model_route_policies_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ai_model_route_policies_task_tier_key" ON "ai_model_route_policies"("task_tier");

CREATE TABLE IF NOT EXISTS "customer_memory_entries" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "customer_id" UUID,
  "identity_id" UUID,
  "channel" TEXT NOT NULL DEFAULT 'CRM',
  "memory_type" TEXT NOT NULL DEFAULT 'CONVERSATION_FACT',
  "language" "LanguageCode" NOT NULL DEFAULT 'FR',
  "summary" TEXT NOT NULL,
  "facts_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "source_reference" TEXT,
  "confidence" DECIMAL(4,3) NOT NULL DEFAULT 0.850,
  "created_by_agent" TEXT,
  "expires_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_memory_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_memory_entries_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "customer_memory_entries_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "customer_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "customer_memory_entries_customer_id_created_at_idx" ON "customer_memory_entries"("customer_id", "created_at");
CREATE INDEX IF NOT EXISTS "customer_memory_entries_identity_id_created_at_idx" ON "customer_memory_entries"("identity_id", "created_at");
CREATE INDEX IF NOT EXISTS "customer_memory_entries_language_memory_type_idx" ON "customer_memory_entries"("language", "memory_type");

CREATE TABLE IF NOT EXISTS "ai_evaluation_cases" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "code" TEXT NOT NULL,
  "agent_id" UUID,
  "agent_slug" TEXT NOT NULL,
  "language" "LanguageCode" NOT NULL DEFAULT 'FR',
  "category" TEXT NOT NULL DEFAULT 'FUNCTIONAL',
  "input_text" TEXT NOT NULL,
  "input_payload_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "expected_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_evaluation_cases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ai_evaluation_cases_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "ai_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "ai_evaluation_cases_code_key" ON "ai_evaluation_cases"("code");
CREATE INDEX IF NOT EXISTS "ai_evaluation_cases_agent_slug_language_idx" ON "ai_evaluation_cases"("agent_slug", "language");

CREATE TABLE IF NOT EXISTS "ai_evaluation_runs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "agent_id" UUID,
  "agent_slug" TEXT NOT NULL DEFAULT 'ALL',
  "total_cases" INTEGER NOT NULL DEFAULT 0,
  "passed_cases" INTEGER NOT NULL DEFAULT 0,
  "failed_cases" INTEGER NOT NULL DEFAULT 0,
  "pass_rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "avg_latency_ms" INTEGER NOT NULL DEFAULT 0,
  "language_breakdown" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "results_json" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "triggered_by_user_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ai_evaluation_runs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ai_evaluation_runs_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "ai_agents"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ai_evaluation_runs_agent_slug_created_at_idx" ON "ai_evaluation_runs"("agent_slug", "created_at");

CREATE TABLE IF NOT EXISTS "outbox_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "aggregate_type" TEXT NOT NULL,
  "aggregate_id" TEXT NOT NULL,
  "event_type" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "destination" TEXT NOT NULL DEFAULT 'N8N_AUTOMATION',
  "payload_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "retry_count" INTEGER NOT NULL DEFAULT 0,
  "max_retries" INTEGER NOT NULL DEFAULT 5,
  "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "delivered_at" TIMESTAMP(3),
  "last_error" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "outbox_events_idempotency_key_key" ON "outbox_events"("idempotency_key");
CREATE INDEX IF NOT EXISTS "outbox_events_status_next_attempt_at_idx" ON "outbox_events"("status", "next_attempt_at");
CREATE INDEX IF NOT EXISTS "outbox_events_event_type_created_at_idx" ON "outbox_events"("event_type", "created_at");
