# INNOV MAROC OS - Architecture & Dependency Report

## 1. Executive Audit Summary
This report documents the verified current-state architecture of `/Users/salim/Downloads/innov`, its module dependency graph, PostgreSQL schema inventory, live integration posture, and concrete architectural gaps required to meet the Master Production Implementation Directive.

## 2. Current Monorepo & Runtime Topology
- **Backend API (`@innov/api`)**: NestJS 10.4 (`apps/api`), TypeScript 5.7, Prisma 6.5, PostgreSQL 16 (`innov_maroc_os` / `innov_maroc_os_test`), Swagger OpenAPI at `/api/docs`, port `4000`.
- **Frontend Web (`@innov/web`)**: Next.js 15.2 App Router (`apps/web`), React 19, TanStack Query 5, Tailwind CSS 3.4, Inter typography, Lucide icons, Vitest + Testing Library, port `3000`.
- **Database**: PostgreSQL 16 with 4 applied migrations (`93` existing tables), authoritative source of truth for CRM, Customer 360, Training, Finance, Communications, Support, Portal, HR, AI, and Audit Logs.
- **Queue Processing**: `JobsModule` supports BullMQ/Redis (`REDIS_ENABLED=true`) with automatic durable PostgreSQL `background_jobs` fallback and dead-letter queue (`DEAD_LETTER`) when Redis is offline.

## 3. Backend Module Dependency Graph
```
AppModule
 ├── CoreDatabaseModule (Global: PrismaService, CryptoService)
 ├── JobsModule (Global: JobsService + BullMQ/Postgres durable queue)
 ├── RealtimeModule (Global: Socket.IO RealtimeGateway)
 ├── AuthModule (JWT, rotating SHA-256 refresh tokens, RFC 6238 TOTP 2FA)
 ├── CrmModule (Leads, Contacts, Companies, Customers 360, Opportunities, Pipelines)
 ├── TrainingModule (3 Poles, 46 Categories, 1,150 Programmes, Sessions, Trainers, Certificates)
 ├── FinanceModule (Moroccan VAT, Quotations PDF, Invoices, Credit Notes, Verified Payments, Expenses)
 ├── LifecycleModule (5-tier Identity Resolution, Website Forms, Appointments, UTC Follow-Ups)
 ├── CommunicationsModule (Multi-mailbox Outlook Graph, Multi-number WhatsApp Cloud, Calls)
 ├── SupportModule & PortalModule (SLA Tickets, isolated external B2B Customer Portal)
 ├── MarketingModule, TasksModule, TeamModule, DocumentsModule, ReportsModule, SettingsModule
 ├── AutomationsModule (Triggers, Conditions, Branches, Delay, Retry -> DLQ)
 ├── IntegrationsModule (Microsoft Graph, WhatsApp Cloud, Meta Lead Ads, Website, SMTP, Payment)
 └── AiModule (currently monolithic; target: independent AI Orchestration & Workforce Layer)
```

## 4. Verified Gap Analysis Against Master Production Directive
| Capability | Current Verified State | Production Gap To Close |
|---|---|---|
| **5 Languages (`FR`, `DARIJA`, `AR`, `EN`, `ES`)** | `LanguageCode` enum has 4 values (`FR`, `AR`, `DARIJA`, `EN`). | Add `ES` to Prisma `LanguageCode` enum and extend deterministic language detection, templates, and evaluation datasets to all 5 languages. |
| **Dedicated AI Orchestration Layer** | `AiOrchestratorService` lives inline inside `ai.module.ts` with single-model OpenAI client. | Extract dedicated modular AI Workforce services (`AiPolicyGuardService`, `AiModelGatewayService`, `SkillsRegistryService`, `CustomerMemoryService`, `AiEvaluationService`, `AiWorkforceService`) independent of CRM business logic. |
| **7 Autonomous Workforce Agents** | 17 legacy assistant slugs exist without mission/scope, instruction version history, structured I/O schemas, execution limits/timeouts, or escalation rules. | Model and seed the 7 canonical autonomous workforce agents (`ai-supervisor`, `customer-experience-agent`, `sales-conversion-agent`, `training-advisor-agent`, `customer-success-agent`, `operations-agent`, `ceo-intelligence-agent`) with full versioned contracts while preserving backward-compatible legacy slugs. |
| **Reusable Versioned Skills Registry** | Absent. | Create `AiSkillDefinition`, `AiSkillVersion`, `AiAgentSkillBinding` tables + CRUD/versioning/execution APIs. |
| **Dynamic Model Gateway** | Direct single-model OpenAI call without task tiering or provider fallback. | Create `AiModelRoutePolicy` + `AiModelGatewayService` supporting task-based dynamic routing (`FAST_CLASSIFICATION`, `BALANCED_EXECUTION`, `DEEP_REASONING`), multi-provider adapters (Gemini / OpenAI), ordered fallbacks, daily cost caps, and honest `DETERMINISTIC_POLICY_FALLBACK` status when keys are absent. |
| **Separate Knowledge vs Customer Memory** | `KnowledgeDocument` exists; no separate per-customer conversation memory store or access policy. | Add `CustomerMemoryEntry` table + `CustomerMemoryService` with strict separation from `KnowledgeDocument`, language tagging, retention/opt-out respect, and agent memory access policy enforcement. |
| **Prompt Injection & Autonomous Policy Guard** | Regex pricing check only; no prompt-injection shield or sensitive-operation policy matrix. | Implement `AiPolicyGuardService` blocking prompt injection/jailbreak/exfiltration attempts (with `AuditLog` security events) and gating financial transactions, refunds, legal commitments, record deletions, and unapproved discounts behind `PENDING_APPROVAL`. |
| **AI Evaluation Datasets (5 Languages)** | Absent. | Add `AiEvaluationCase` + `AiEvaluationRun` tables, seed multilingual test cases across `FR`, `DARIJA`, `AR`, `EN`, `ES` plus prompt-injection red-team cases, and expose automated eval execution & quality metrics APIs. |
| **Transactional Outbox & n8n Integration** | Inline event firing; no transactional outbox table, no `N8N_AUTOMATION` adapter, no n8n workflow blueprints. | Add `OutboxEvent` table with atomic transactional enqueue, idempotency key, retry/backoff, DLQ replay, `N8N_AUTOMATION` adapter, signed outbound n8n dispatch, signed inbound `POST /integrations/webhooks/n8n`, and reusable blueprints under `infra/n8n/workflows/`. |
| **Webhook Signature Hardening** | Website HMAC verified; WhatsApp `x-hub-signature-256` and Graph `clientState` unverified. | Enforce HMAC-SHA256 verification on WhatsApp (`META_APP_SECRET`) and n8n (`N8N_WEBHOOK_SECRET`), and `clientState` verification on Microsoft Graph (`MS_GRAPH_WEBHOOK_CLIENT_STATE`). |

## 5. External Dependencies & Security Posture
- **Installed Runtime Dependencies**: NestJS 10, Prisma 6.5, Zod 3.24, BullMQ 5.34, IORedis 5.4, OpenAI 4.86, Nodemailer 6.10, Helmet 8, bcryptjs 2.4, native `fetch` (Node 20+) for Gemini REST / Microsoft Graph / WhatsApp Cloud / n8n HTTP calls (zero unnecessary new dependencies required).
- **Honest External Status Policy**: No adapter simulates external delivery success. Unconfigured providers report `CONFIGURATION_INCOMPLETE`; live HTTP errors report `SYNCHRONIZATION_ERROR` or `AUTHENTICATION_REQUIRED`.
