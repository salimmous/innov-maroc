# INNOV MAROC OS - System Architecture

## 1. Platform Stack & Core Principles
- **Monorepo**: `pnpm` workspaces (`apps/api`, `apps/web`).
- **Authoritative Database**: PostgreSQL 16 managed via Prisma ORM 6 (`apps/api/prisma/schema.prisma`, `111` models, `112` tables, `6` applied migrations). Zero external workflow tools own CRM or business state.
- **Backend (`apps/api`)**: NestJS 11 modular monolith (`19` feature/core modules imported in `apps/api/src/app.module.ts`), global `ThrottlerGuard` (`180` req/min), `JwtAuthGuard`, `PermissionsGuard`, `EnvelopeAndAuditInterceptor`, `GlobalExceptionFilter`, and `{ rawBody: true }`.
- **Frontend (`apps/web`)**: Next.js 15.2 App Router (`24` static/dynamic routes), React 19, Tailwind CSS 3.4 ("Premium White Enterprise SaaS"), TanStack Query, single-flight JWT refresh client, permission-guarded `AppShell` and `AppHeader` quick-create actions, interactive visual workflow editor, and `ConfirmDialog` safety modals.
- **Async & Native Automation**: Native in-process `OutboxService`, `JobsService` (Redis/BullMQ when enabled with per-worker connections, PostgreSQL polling fallback otherwise), and `AutomationsService` (`DELAY` pause/resume, `AND`/`OR` branching, approval role gating, step idempotency).

## 2. Backend Module Inventory (`apps/api/src/modules/`)
- **Core Infrastructure**: `CoreDatabaseModule`, `AuthModule`, `JobsModule` (`JobsService` + `OutboxService`), `RealtimeModule` (Socket.IO restricted to `CORS_ORIGINS`), `SettingsModule`.
- **CRM & Lifecycle**: `CrmModule`, `LifecycleModule` (Customer 360 identity resolution, deduplication, consent & suppression), `MarketingModule` (segments, templates, SMTP campaign dispatcher & analytics), `CommunicationsModule` (Outlook/Graph & WhatsApp Cloud unified inbox).
- **Training Operations**: `TrainingModule` (programmes, taxonomy, overlapping trainer/room prevention, atomic `$transaction` registration/waitlist, attendance, PDF certificate rendering & public verify code endpoint, session profitability).
- **Sales & Finance**: `FinanceModule` (tax configs, quotations, quotation->invoice conversion lock, invoices, credit notes, atomic payment recording/overpayment guard & treasurer verification, expense approval gate).
- **Workforce, Tasks, Vault, Support & Portal**: `TeamModule`, `TasksModule`, `DocumentsModule`, `ReportsModule` (BI dashboard, formula-safe CSV/XLSX/PDF exports with date range filtering), `SupportModule`, `PortalModule` (header-only `x-portal-token`, scoped data isolation, customer document downloads).
- **AI & Native Workflows**: `AiModule` (`AiWorkforceService`, `AiOrchestratorService`, `AiPolicyGuardService`, `AiModelGatewayService`, `SkillsRegistryService`, `CustomerMemoryService`, `AiEvaluationService`), `AutomationsModule`.
