# INNOV MAROC OS - Autonomous AI Workforce & Unified Orchestration

## 1. Unified Safety, Routing & Memory Pipeline
Both the 7-agent autonomous workforce (`AiWorkforceService`) and legacy domain helper calls (`AiOrchestratorService`) enforce a single shared pipeline in `apps/api/src/modules/ai/`:
1. **Policy & Prompt Injection Guard (`AiPolicyGuardService`)**:
   - Detects language (`FR`, `DARIJA`, `AR`, `EN`, `ES`).
   - Blocks prompt injection/jailbreak/exfiltration attempts across all supported scripts via `inspectPromptInjection` (`AiExecutionStatus.BLOCKED_POLICY`, `SECURITY_PROMPT_INJECTION_BLOCKED` audit entry).
   - Redacts emails, phone numbers, CIN, and RIB identifiers for CNDP Law 09-08 compliance before external LLM requests.
   - Enforces post-generation `violatesHumanDisclosure` checks and gates binding financial, discount (`amountMad > 0`), or commitment outputs into `AiApproval` (`PENDING_APPROVAL`).
2. **Model Gateway (`AiModelGatewayService`)**:
   - Supports task-based routing tiers (`FAST_CLASSIFICATION`, `BALANCED_EXECUTION`, `DEEP_REASONING`).
   - Provider chain supports `GEMINI` (`GEMINI_API_KEY`), OpenAI-compatible endpoints including RelayRouter (`RELAYROUTER_API_KEY` / `RELAYROUTER_BASE_URL`), and standard `OPENAI` (`OPENAI_API_KEY` / `OPENAI_BASE_URL`), with request timeout and effective daily USD budget caps (`Math.min(agentDailyCapUsd, policyDailyBudgetUsd)`).
   - Falls back cleanly to `DETERMINISTIC_POLICY_FALLBACK` when providers are unconfigured or rate-limited.
3. **Separated Retrieval Layers**:
   - **Verified Company Knowledge (`KnowledgeDocument`)**: Retrieved alongside active verified training catalog entries (`TrainingProgramme` matching `title`, `description`, `subcategoryLabel`, `reference` with Unicode `\p{L}\p{N}` tokenization).
   - **Customer Conversation Memory (`CustomerMemoryService`)**: Strictly isolated per `customerId` / `identityId`, scoped by agent `memoryAccessPolicyJson`, expiration dates, and injection checks.

## 2. 7 Canonical Workforce Agents
1. `ai-supervisor` (Supervisor & triage router)
2. `customer-experience-agent` (Inbox triage & multilingual support)
3. `sales-conversion-agent` (Lead qualification, catalog orientation, supervised quotes)
4. `training-advisor-agent` (Catalogue recommendations, CSF/OFPPT guidance)
5. `customer-success-agent` (Post-registration follow-up, feedback, retention)
6. `operations-agent` (Logistics checklists, tasks, outbox/automation recovery)
7. `ceo-intelligence-agent` (Executive briefs & financial KPI synthesis; restricted via `finance:read` or `ai_agents:manage` permission check)

## 3. Versioning, Skills Registry & Evals
- System prompts are immutably versioned in `AiAgentInstructionVersion`.
- Reusable capabilities live in `AiSkillDefinition`, `AiSkillVersion`, and `AiAgentSkillBinding`.
- Automated evaluation harness (`AiEvaluationService` & `POST /ai/evaluations/run` guarded by `ai_agents:manage`) verifies `FR`, `DARIJA`, `AR`, `EN`, `ES`, and red-team prompt injection cases (`100%` pass rate verified in E2E).
