# INNOV MAROC Business OS - Autonomous AI Agent Platform

## 1. Unified Orchestration & 24 Specialized Personas Mapped to 7 Core Workforce Agents
Implemented across `apps/api/src/modules/ai/` (`AiWorkforceService`, `AiOrchestratorService`, `AiPolicyGuardService`, `AiModelGatewayService`, `CustomerMemoryService`), sharing authorized Customer 360 context and the verified `knowledge_documents` RAG store (see [docs/AI_WORKFORCE.md](docs/AI_WORKFORCE.md)):

1. `central-orchestrator` (`LEVEL_3_CONTROLLED_AUTONOMY`): Routes prompts/events, enforces CNDP PII redaction and approval gates.
2. `email-agent` (`LEVEL_2_SUPERVISED`): Classifies Outlook threads, summarizes context, drafts replies.
3. `whatsapp-agent` (`LEVEL_2_SUPERVISED`): Multilingual FR/AR/Moroccan Darija/EN replies with Customer 360 context and 24h window awareness.
4. `lead-agent` (`LEVEL_3_CONTROLLED_AUTONOMY`): Classifies leads across 3 poles / 46 categories, computes priority score, suggests owner.
5. `customer-intelligence-agent` (`LEVEL_1_ASSISTANT`): Synthesizes Customer 360 timelines, flags risk indicators, recommends next action.
6. `identity-agent` (`LEVEL_1_ASSISTANT`): Detects ambiguous corporate/contact duplicates without auto-merging.
7. `sales-agent` (`LEVEL_2_SUPERVISED`): Prepares B2B/CSF commercial proposals using verified catalogue prices (`Sur devis` when unlisted).
8. `training-agent` (`LEVEL_2_SUPERVISED`): Recommends verified programmes, open sessions, and conflict-free trainers.
9. `appointment-agent` (`LEVEL_2_SUPERVISED`): Classifies `TRAINING` vs `CONSULTING` RDV requests and proposes slots without auto-confirming.
10. `finance-agent` (`LEVEL_2_SUPERVISED`): Summarizes overdue receivables and prepares approval-gated payment reminders.
11. `follow-up-agent` (`LEVEL_2_SUPERVISED`): Monitors J0/J+2/J+5/J+10/J+15 sequences and halts immediately on customer reply or opt-out.
12. `marketing-agent` (`LEVEL_2_SUPERVISED`): Segments Law 09-08 opted-in contacts and drafts unsubscribe-compliant campaigns.
13. `support-agent` (`LEVEL_2_SUPERVISED`): Triages support tickets, assigns SLA priority, drafts verified replies, escalates complaints.
14. `reporting-agent` (`LEVEL_1_ASSISTANT`): Generates executive summaries strictly from live PostgreSQL metrics.
15. `retention-agent` (`LEVEL_2_SUPERVISED`): Detects inactive B2B accounts and CSF renewal windows.
16. `team-agent` (`LEVEL_1_ASSISTANT`): Analyzes department task queues and overdue workloads.
17. `knowledge-agent` (`LEVEL_1_ASSISTANT`): Serves verified INNOV MAROC policy excerpts.

## 2. Operational Controls & Governance
- **Pause & Resume**: `POST /api/v1/ai/agents/:id/pause` & `POST /api/v1/ai/agents/:id/resume` (paused agents reject execution immediately).
- **Human Handover**: `POST /api/v1/ai/executions/:id/handover` halts autonomous processing and assigns a `CRITICAL` human task.
- **Cost & Latency Analytics**: `GET /api/v1/ai/analytics` tracks token consumption, USD cost estimates, average latency, and approval rates per agent.
- **Mandatory Human Approval**: Financial commitments, pricing/discounts, payment verification, contracts, and complaints always enter `PENDING_APPROVAL` (`ai_approvals`).

---

## Master Production AI Workforce Layer (Added 2026-11-29)

### 1. Seven Canonical Autonomous Workforce Agents (`isWorkforceCore = true`)
| Slug | Name | Autonomy Level | Model Tier | Allowed Core Tools | Policy-Gated / Denied Boundaries |
|---|---|---|---|---|---|
| `ai-supervisor` | AI Supervisor | `LEVEL_3_CONTROLLED_AUTONOMY` | `DEEP_REASONING` (`gemini-2.5-pro`) | `route_agent`, `classify_intent`, `detect_language`, `search_knowledge`, `read_customer_memory`, `create_internal_task` | Escalates financial/legal/deletion; blocks prompt injections |
| `customer-experience-agent` | Customer Experience Agent | `LEVEL_2_SUPERVISED` | `BALANCED_EXECUTION` (`gemini-2.5-flash`) | `detect_language`, `classify_intent`, `search_knowledge`, `read_customer_memory`, `write_customer_memory`, `draft_response`, `create_internal_task` | Cannot send unapproved pricing or ignore opt-outs |
| `sales-conversion-agent` | Sales & Conversion Agent | `LEVEL_3_CONTROLLED_AUTONOMY` | `BALANCED_EXECUTION` (`gemini-2.5-flash`) | `score_lead`, `classify_intent`, `search_catalogue`, `search_knowledge`, `read_customer_memory`, `write_customer_memory`, `create_internal_task`, `draft_response` | Unapproved discounts (>0%) and binding quotes gated to `PENDING_APPROVAL` |
| `training-advisor-agent` | Training Advisor Agent | `LEVEL_3_CONTROLLED_AUTONOMY` | `BALANCED_EXECUTION` (`gemini-2.5-flash`) | `search_catalogue`, `recommend_training`, `search_knowledge`, `read_customer_memory`, `draft_response` | Strictly grounded in verified PostgreSQL 1,150-programme catalogue |
| `customer-success-agent` | Customer Success Agent | `LEVEL_3_CONTROLLED_AUTONOMY` | `BALANCED_EXECUTION` (`gemini-2.5-flash`) | `triage_support_ticket`, `summarize_customer`, `read_customer_memory`, `write_customer_memory`, `search_knowledge`, `create_internal_task` | Refund requests (`issue_refund`) gated behind Finance Director approval |
| `operations-agent` | Operations Agent | `LEVEL_3_CONTROLLED_AUTONOMY` | `BALANCED_EXECUTION` (`gemini-2.5-flash`) | `create_internal_task`, `search_knowledge`, `search_catalogue`, `classify_intent` | Cannot alter tax rules, payments, or delete critical records |
| `ceo-intelligence-agent` | CEO Intelligence Agent | `LEVEL_1_ASSISTANT` | `DEEP_REASONING` (`gemini-2.5-pro`) | `generate_executive_brief`, `search_knowledge`, `classify_intent` | Read-only executive intelligence from authoritative PostgreSQL data |

### 2. Versioned Skills Registry, Dynamic Model Gateway & Memory Separation
- **Skills Registry**: Persisted in `ai_skill_definitions`, `ai_skill_versions`, and `ai_agent_skill_bindings` (`GET/POST /api/v1/ai/skills`, `POST /api/v1/ai/skills/:id/versions`, `POST /api/v1/ai/agents/:agentId/skills/:skillId`).
- **Instruction Versioning**: Immutable prompt revisions stored in `ai_agent_instruction_versions` (`POST /api/v1/ai/workforce/agents/:id/instructions`).
- **Dynamic Model Gateway**: `AiModelGatewayService` routes tasks dynamically across `FAST_CLASSIFICATION`, `BALANCED_EXECUTION`, and `DEEP_REASONING` (`ai_model_route_policies`), tracks token usage/latency/cost USD per run, enforces `dailyCostCapUsd`, and reports honest `DETERMINISTIC_POLICY_FALLBACK` when external LLM keys are unconfigured.
- **Separate Knowledge vs Customer Memory**: Company knowledge lives in `knowledge_documents`; per-customer conversation facts live separately in `customer_memory_entries` (`GET/POST /api/v1/ai/memory`) governed by each agent's `memoryAccessPolicyJson`.
- **5-Language Support & Automated Evaluations**: Full support across French (`FR`), Moroccan Darija (`DARIJA`), Modern Standard Arabic (`AR`), English (`EN`), and Spanish (`ES`) with persisted evaluation datasets (`ai_evaluation_cases`, `ai_evaluation_runs`, `POST /api/v1/ai/evaluations/run`).
