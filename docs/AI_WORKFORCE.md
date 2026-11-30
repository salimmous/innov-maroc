# INNOV MAROC OS — Autonomous AI Workforce & Orchestration

## 1. Unified Safety, Routing & Memory Pipeline

All requests to the 7-agent autonomous workforce (`AiWorkforceService`) and central router (`AiOrchestratorService`) execute inside `apps/api/src/modules/ai/`:

1. **Policy, Domain RBAC & Prompt Injection Guard (`AiPolicyGuardService`)**:
   - Deterministic 5-language classification: `FR`, `DARIJA`, `AR`, `EN`, `ES`.
   - Prompt-injection/jailbreak/exfiltration blocking (`inspectPromptInjection`) logging `SECURITY_PROMPT_INJECTION_BLOCKED` in `AuditLog`.
   - Strict CNDP Law 09-08 PII redaction (`redactPiiForCndp`) preserving legitimate `MAD` pricing while masking `15`-digit ICE identifiers, emails, phone numbers, and secrets prior to external LLM requests.
   - Module-specific domain RBAC (`getRequiredPermissionsForAgent`) enforced across `/ai/workforce/execute`, `/ai/orchestrate`, `/ai/agents/:slug/execute`, and `/ai/memory`:
     - `finance-agent` -> `['finance:read']`
     - `sales-conversion-agent` -> `['crm:read']` (`['finance:read']` for `draft_quotation`)
     - `customer-experience-agent` -> `['communications:read']`
     - `customer-success-agent` -> `['support:read']`
     - `training-advisor-agent` -> `['training:read']`
     - `operations-agent` -> `['tasks:read', 'hr:read']`
     - `ceo-intelligence-agent` / `reporting-agent` -> `['reports:read']`

2. **Dynamic Model Gateway (`AiModelGatewayService`)**:
   - Tiers: `FAST_CLASSIFICATION`, `BALANCED_EXECUTION`, `DEEP_REASONING`.
   - Adapters: `GEMINI` (header auth via `x-goog-api-key`), OpenAI-compatible RelayRouter (`RELAYROUTER_API_KEY` / `RELAYROUTER_BASE_URL`), and standard `OPENAI` (`OPENAI_API_KEY` / `OPENAI_BASE_URL`), enforcing daily cost caps and clean `DETERMINISTIC_POLICY_FALLBACK` when provider keys are unset.

3. **Versioned Instructions, Skills, Retrieval & Memory**:
   - Startup `bootstrapWorkforceCatalog` and `ensureDefaultRoutePolicy` preserve operator/admin customizations cleanly (`update: {}`).
   - Execution binds live `AiAgentInstructionVersion`, `AiSkillVersion` contracts, and structured `outputSchemaJson` validation.
   - `searchKnowledge` uses accent-normalized Unicode tokenization + trigram cosine similarity across `KnowledgeDocument` and active `TrainingProgramme` records.
   - `CustomerMemoryService` isolates conversational memory per `customerId`/`identityId` with `memoryAccessPolicyJson` enforcement and prompt-injection filtering.
   - Human approval review (`POST /ai/executions/:id/review`) executes approved queued mutations (`approve: true`) and logs audit events.
   - `AiEvaluationService` supports live model execution and offline `dryRun` checks across 5 languages plus red-team prompt-injection cases.

---

## 2. 7 Canonical Workforce Agents

1. `ai-supervisor` — Central triage, specialist delegation & escalation coordinator
2. `customer-experience-agent` — Multilingual Outlook & WhatsApp inbox triage & drafts
3. `sales-conversion-agent` — Lead scoring, opportunity analysis & supervised quotation drafts
4. `training-advisor-agent` — Catalogue matching, inter/intra guidance & CSF/OFPPT advisory
5. `customer-success-agent` — Support ticket triage (`triage_support_ticket`) & Customer 360 summaries (`summarize_customer`)
6. `operations-agent` — DB-backed backlog diagnostics, overdue tasks, queue & outbox monitoring
7. `ceo-intelligence-agent` — Executive KPI synthesis & multi-department operational briefs
