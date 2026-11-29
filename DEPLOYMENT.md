# INNOV MAROC Business OS - Production Deployment, Monitoring & Recovery Guide

## 1. Prerequisites
- **Containerized Production**: Docker Engine 24+ and Docker Compose v2 (`docker-compose.yml` provisions `postgres:16-alpine`, `redis:7-alpine`, `@innov/api`, and `@innov/web`).
- **Bare-Metal / Workstation**: Node.js 20+ (`pnpm 10.7.0`), PostgreSQL 16+, and optional Redis 7+ (`JobsService` automatically switches between `BullMQ` on Redis when `REDIS_ENABLED=true` and durable PostgreSQL background workers when `REDIS_ENABLED=false`).

## 2. Required Production Secrets (`.env`)
Copy `.env.example` to `.env` and populate:
- **Core Security**: `DATABASE_URL`, `JWT_ACCESS_SECRET` (64-char hex), `ENCRYPTION_MASTER_KEY` (64-char hex for AES-256-GCM vault), `INITIAL_ADMIN_PASSWORD`, `WEBSITE_WEBHOOK_SECRET`.
- **Microsoft Outlook Multi-Mailbox (`MICROSOFT_GRAPH`)**: `MS_GRAPH_CLIENT_ID`, `MS_GRAPH_CLIENT_SECRET`, `MS_GRAPH_TENANT_ID`, `MS_GRAPH_REDIRECT_URI`.
- **Official WhatsApp Cloud (`WHATSAPP_CLOUD`)**: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.
- **AI, Email, Meta & Captcha**: `OPENAI_API_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `META_APP_ID`, `META_PAGE_ACCESS_TOKEN`, `TURNSTILE_SECRET_KEY` (or `RECAPTCHA_SECRET_KEY`).

## 3. Zero-Downtime Migration & Startup Sequence
```bash
# 1. Apply committed Prisma migrations without resetting data
pnpm --filter @innov/api prisma:migrate:deploy

# 2. Seed system roles, 35 permissions, 3 poles, 46 categories, 1,150 programmes, 17 AI agents & 9 workflows (idempotent)
cd apps/api && npx ts-node prisma/seed.ts && cd ../..

# 3. Build backend and frontend
pnpm --filter @innov/api build
pnpm --filter @innov/web build

# 4. Launch via Docker Compose (or process supervisor)
docker compose up -d --build
```

## 4. Health Monitoring, Queues & Alerting
- **Liveness & Readiness Probe**: `GET /api/v1/health` returns PostgreSQL connectivity, queue mode, dead-letter count, and live adapter states.
- **Queue & DLQ Replay**: `GET /api/v1/settings/queues`, `POST /api/v1/automations/executions/:id/replay`, and `POST /api/v1/lifecycle/acquisition/events/:id/replay`.
- **Audit Trail**: `GET /api/v1/settings/audit-logs`.

## 5. Backup, Verification & Disaster Recovery
- **Application Snapshot Backup & Integrity Verification**:
  - Create snapshot: `POST /api/v1/settings/backups`
  - Verify snapshot integrity: `POST /api/v1/settings/backups/:filename/verify`
- **Full PostgreSQL Physical/Logical Backup & Restore**:
  ```bash
  ./scripts/backup-postgres.sh
  gunzip -c backups/innov_maroc_pgdump_YYYYMMDDTHHMMSSZ.sql.gz | psql "$DATABASE_URL"
  ```
