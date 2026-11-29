# INNOV MAROC OS - Phased Production Implementation Plan

## Phase 1: Database Migration & Core Schema Evolution
- **Scope**: Add Prisma migration `20261129171500_ai_workforce_outbox_n8n` (applied via `prisma migrate deploy` to both `innov_maroc_os` and `innov_maroc_os_test`).
- **Schema Additions**:
  - Extend `LanguageCode` enum with `ES` (`FR`, `AR`, `DARIJA`, `EN`, `ES`).
  - Extend `AiAgent` with `mission`, `scopeBoundariesJson`, `deniedToolsJson`, `inputSchemaJson`, `outputSchemaJson`, `memoryAccessPolicyJson`, `maxSteps`, `timeoutMs`, `dailyCostCapUsd`, `escalationRulesJson`, `isWorkforceCore`.
  - Add `AiAgentInstructionVersion` (immutable versioned system prompts).
  - Add `AiSkillDefinition`, `AiSkillVersion`, `AiAgentSkillBinding` (reusable versioned Skills Registry).
  - Add `AiModelRoutePolicy` (task-based dynamic routing, primary/fallback provider chain, token pricing, daily cost limit).
  - Add `CustomerMemoryEntry` (isolated customer conversation memory separate from `KnowledgeDocument`).
  - Add `AiEvaluationCase`, `AiEvaluationRun` (5-language + prompt-injection evaluation datasets and run metrics).
  - Add `OutboxEvent` (transactional outbox with unique `idempotencyKey`, `PENDING`/`PROCESSING`/`DELIVERED`/`FAILED`/`DEAD_LETTER`, retry backoff, DLQ replay).
- **Acceptance Criteria**: Migration deploys cleanly with zero data loss on existing 93 tables; Prisma client regenerates with 0 type errors.

## Phase 2: Dedicated AI Orchestration Layer (Policy Guard, Model Gateway, Skills Registry)
- **Scope**: Modular services under `apps/api/src/modules/ai/`:
  - `ai-policy-guard.service.ts`: Deterministic 5-language detector (`FR`, `DARIJA`, `AR`, `EN`, `ES`), prompt-injection detector & sanitizer, deterministic authorization matrix gating sensitive actions (financial transfers, refunds, legally binding commitments, critical record deletion, unapproved discounts) behind human approval, CNDP Law 09-08 PII redaction.
  - `ai-model-gateway.service.ts`: Dynamic task-tier routing (`FAST_CLASSIFICATION`, `BALANCED_EXECUTION`, `DEEP_REASONING`), real Gemini & OpenAI HTTP/SDK calls with ordered fallback chain, daily cost cap guard, honest `LIVE` vs `DETERMINISTIC_POLICY_FALLBACK` status, exact cost/token/latency telemetry.
  - `skills-registry.service.ts`: Versioned skill registry CRUD, active version binding to agents, Zod/JSON schema validation for skill inputs/outputs, verified tool execution dispatcher.
- **Acceptance Criteria**: Unit tests pass for all 5 languages, prompt injection blocking, sensitive-action gating, dynamic routing & fallback.

## Phase 3: 7-Agent Autonomous AI Workforce, Customer Memory & 5-Language Evaluations
- **Scope**:
  - `customer-memory.service.ts`: Isolated customer conversation memory CRUD/search with opt-out check and agent memory access policy enforcement (strictly separate from `KnowledgeDocument`).
  - `ai-evaluation.service.ts`: Seeded evaluation datasets covering `FR`, `DARIJA`, `AR`, `EN`, `ES` + prompt-injection red-team cases; automated runner persisting pass rate, average latency, and failure breakdown.
  - `ai-workforce.service.ts` + updated `seed.ts`: Seed and wire the 7 canonical autonomous agents (`ai-supervisor`, `customer-experience-agent`, `sales-conversion-agent`, `training-advisor-agent`, `customer-success-agent`, `operations-agent`, `ceo-intelligence-agent`) with full versioned contracts, skill bindings, validated -> executed -> verified -> audit-logged tool execution.
- **Acceptance Criteria**: Approved routine actions execute autonomously and write verified audit logs; sensitive actions return `PENDING_APPROVAL` without mutating financial/critical records; prompt injections are blocked and logged; 5-language eval suite executes end-to-end with 100% deterministic policy pass rate.

## Phase 4: Transactional Outbox, n8n Integration & Communications Security Hardening
- **Scope**:
  - `outbox.service.ts` + controller (`OutboxModule` / inside `JobsModule`): Atomic transactional outbox enqueue (`enqueueInTx`), idempotent deduplication, scheduled dispatcher with exponential backoff, Dead-Letter queue and manual replay.
  - `N8N_AUTOMATION` adapter in `IntegrationsModule`: Signed outbound webhook dispatch (`X-Innov-Outbox-Signature` HMAC-SHA256) from Outbox to n8n + signed inbound callback `POST /api/v1/integrations/webhooks/n8n` (HMAC verified + idempotent).
  - Reusable n8n workflow blueprints committed in `infra/n8n/workflows/`.
  - Webhook signature hardening: WhatsApp `x-hub-signature-256` (`META_APP_SECRET`) and Microsoft Graph `clientState` (`MS_GRAPH_WEBHOOK_CLIENT_STATE`) verification; 5-language (`ES` included) communication analysis and attachment verification.
- **Acceptance Criteria**: Forged signatures rejected with HTTP 401/403; duplicate events deduplicated idempotently; outbox records persist atomically and replay cleanly from DLQ.

## Phase 5: Light Enterprise UI Control Centers
- **Scope**:
  - Upgrade `/ai-agents` with 6 functional tabs: 7-Agent Workforce (mission, instruction versioning, skills, limits, pause/resume), Skills Registry, Model Gateway & Routing/Cost, Customer Memory vs Knowledge Base, 5-Language AI Evaluations Runner, Approvals & Audit Trail.
  - Upgrade `/settings` (`Integrations` & `Queues` tabs) with `N8N_AUTOMATION` adapter status, Transactional Outbox monitor, manual dispatch, and DLQ replay.
- **Acceptance Criteria**: Zero dead buttons; all actions execute real API endpoints; consistent white enterprise design tokens; `tsc --noEmit`, Vitest, and `next build` pass cleanly.

## Phase 6: Automated Verification & Production Documentation
- **Scope**: Unit tests (Jest + Vitest), full E2E integration suite (`ai-workforce-production.e2e-spec.ts` + existing 3 E2E suites with `--runInBand`), live API + Web server verification, and updated documentation (`AI_AGENTS.md`, `INTEGRATIONS.md`, `AUTOMATIONS.md`, `SECURITY.md`, `TESTING_REPORT.md`).
- **Acceptance Criteria**: 100% of unit tests, E2E suites, typechecks, and production builds pass with zero skipped assertions.
