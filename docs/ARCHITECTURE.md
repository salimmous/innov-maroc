# INNOV MAROC OS — System Architecture

## 1. Platform Stack & Core Principles
- **Monorepo**: `pnpm@10.7.0` workspaces (`apps/api`, `apps/web`).
- **Authoritative Database**: PostgreSQL `16` managed via Prisma ORM `6.5.0` (`apps/api/prisma/schema.prisma`, **`113` Prisma models / `114` physical tables across `7` applied migrations**). Zero external workflow tools own CRM or business state.
- **Backend (`apps/api`)**: NestJS `10.4.15` modular monolith (`19` feature/core modules imported in `apps/api/src/app.module.ts`), Express `trust proxy = 1`, `{ rawBody: true }`, global `ThrottlerGuard`, `JwtAuthGuard`, `PermissionsGuard`, `EnvelopeAndAuditInterceptor`, `GlobalExceptionFilter`, and strict `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`.
- **Frontend (`apps/web`)**: Next.js `15.2.0` App Router (`24` static/dynamic routes), React `19.0.0`, Tailwind CSS `3.4`, TanStack Query `5.66.0`, Socket.IO client `4.8.1`, CSP/HSTS security headers (`next.config.ts`), single-flight JWT refresh recovery, RBAC-filtered shell/command-palette, and Vitest test coverage.
- **CI Pipeline (`.github/workflows/ci.yml`)**: Automated typecheck, lint, unit tests (`@innov/api` + `@innov/web`), production builds, bash backup script syntax validation, and PostgreSQL 16 service E2E verification.

---

## 2. Backend Module Inventory (`apps/api/src/modules/`)

- **Core Infrastructure**: `CoreDatabaseModule` (atomic `DocumentCounter`, `CryptoService`), `AuthModule` (JWT `tokenVersion` + `passwordChangedAt`, single-use refresh rotation, TOTP replay lock), `JobsModule` (`JobsService` + `OutboxService`), `RealtimeModule` (Socket.IO `/events` with live DB auth + role/perm rooms), `SettingsModule` (AES-256-GCM backups, queue replay, CNDP Law 09-08 privacy).
- **CRM & Lifecycle**: `CrmModule` (Leads, CSV import/escaping export, merge transactions, Customer 360, Calls), `LifecycleModule` (5-tier identity resolution, CAPTCHA-signed public forms, `Africa/Casablanca` appointments, staff opt-out), `MarketingModule` (segments, templates, `GET/POST` unsubscribe, SMTP & `SCHEDULED` campaign cron), `CommunicationsModule` (MS Graph delta sync + Outlook compose, WhatsApp Cloud inbound/takeover/receipts, allowlist HTML sanitizer).
- **Training Operations**: `TrainingModule` (`FOR UPDATE ::uuid` session registration lock, trainer/room conflict check, waitlist promotion, attendance-gated PDF certificates + public verification endpoint, approaching-session cron, profitability).
- **Sales & Finance**: `FinanceModule` (Moroccan VAT, atomic `DocumentCounter` references `DEV-`/`FAC-`/`AVO-`/`PAY-`/`REC-`, transactional conversion locks, verification queue, bank reconciliation, audited partial/full refunds, overdue-invoice cron, expenses).
- **Workforce, Tasks, Vault, Support & Portal**: `TeamModule` (SoD protections, `groupBy` perf analytics, attendance/approvals), `TasksModule` (`@Cron` overdue escalation, assignee/owner calendar isolation), `DocumentsModule` (magic-byte upload validation, `nosniff`, contracts), `ReportsModule` (`dashboard:read`/`reports:read` gated BI metrics, formula-safe exports), `SupportModule`, `PortalModule` (deny-by-default scopes, `#token=` fragment delivery, portal PDF downloads & ticket replies).
- **AI & Native Workflows**: `AiModule` (`AiWorkforceService`, `AiOrchestratorService`, `AiPolicyGuardService`, `AiModelGatewayService`, `SkillsRegistryService`, `CustomerMemoryService`, `AiEvaluationService`), `AutomationsModule` (`17` triggers, `WorkflowVersion` snapshots, crash recovery, strict state machine + `REJECTED`, `WORKFLOW_ACTION_REGISTRY`).
