# INNOV MAROC Business OS - Production Deployment, Monitoring & Recovery Guide

## 1. Prerequisites
- **Containerized Production**: Docker Engine 24+ and Docker Compose v2 (`docker-compose.yml` provisions `postgres:16-alpine`, `redis:7-alpine`, `@innov/api`, and `@innov/web`).
- **Bare-Metal / Workstation**: Node.js 20+ (`pnpm 10.7.0`), PostgreSQL 16+, and optional Redis 7+ (`JobsService` automatically switches between `BullMQ` on Redis when `REDIS_ENABLED=true` and durable PostgreSQL background workers when `REDIS_ENABLED=false`).

## 2. Required Production Secrets (`.env`)
Copy `.env.example` to `.env` and populate strong random values before launching (`docker-compose.yml` fails fast if production secrets are unset; for local dev overrides use `docker compose -f docker-compose.yml -f docker-compose.dev.yml up`):
- **Core Security**: `DATABASE_URL`, `POSTGRES_PASSWORD`, `CORS_ORIGINS`, `JWT_ACCESS_SECRET` (64-char hex, rejected in prod if weak/default), `JWT_REFRESH_SECRET` (64-char hex), `ENCRYPTION_MASTER_KEY` (64-char hex, rejected in prod if weak/default), `INITIAL_ADMIN_PASSWORD`, `WEBSITE_WEBHOOK_SECRET`, `INBOUND_WEBHOOK_SECRET`, `CAPTCHA_CHALLENGE_SECRET`.
- **Microsoft Outlook Multi-Mailbox (`MICROSOFT_GRAPH`)**: `MS_GRAPH_CLIENT_ID`, `MS_GRAPH_CLIENT_SECRET`, `MS_GRAPH_TENANT_ID`, `MS_GRAPH_REDIRECT_URI`, `MS_GRAPH_WEBHOOK_CLIENT_STATE`.
- **Official WhatsApp Cloud (`WHATSAPP_CLOUD`)**: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `META_APP_SECRET`.
- **AI Gateway, Email & Meta**: `GEMINI_API_KEY`, `RELAYROUTER_API_KEY`, `RELAYROUTER_BASE_URL`, `OPENAI_API_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `META_APP_ID`, `META_PAGE_ACCESS_TOKEN`.

## 3. Zero-Downtime Migration & Startup Sequence
```bash
# 1. Apply committed Prisma migrations without resetting data (7 migrations)
pnpm --filter @innov/api prisma:migrate:deploy

# 2. Seed system roles, permissions, 3 poles, 46 categories, 1,150 programmes, 24 AI agents (7 core workforce) & 9 workflows (idempotent)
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
