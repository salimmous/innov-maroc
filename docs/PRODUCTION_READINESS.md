# INNOV MAROC OS - Production Readiness Assessment

## 1. Go / Conditional-Go Status: **CONDITIONALLY READY FOR PRODUCTION**
Software architecture, security boundaries, transactional business rules, AI governance, native automation orchestration, and database migrations are verified complete across backend and frontend builds/tests. Live deployment requires supplying production environment credentials and running container/runtime smoke checks in the target environment.

## 2. Production Pre-Flight Checklist

### Code & Data Readiness (Verified Complete)
- [x] `n8n` removed (`infra/n8n` deleted, `NATIVE_AUTOMATION` in-process outbox + `/integrations/webhooks/signed` live).
- [x] Fail-closed startup checks in `NODE_ENV=production` for `JWT_ACCESS_SECRET`, `ENCRYPTION_MASTER_KEY`, `META_APP_SECRET`, and `MS_GRAPH_WEBHOOK_CLIENT_STATE`, plus strict global `ValidationPipe` (`whitelist: true, forbidNonWhitelisted: true`).
- [x] Production `docker-compose.yml` free of hardcoded default secrets (dev overrides separated to `docker-compose.dev.yml`).
- [x] Single-flight token refresh lock, RBAC route/menu filtering, `ConfirmDialog` safeguards on destructive operations, and Swagger gated behind `!isProd || ENABLE_SWAGGER=true`.
- [x] `6/6` Prisma migrations applied cleanly (`20261130001819_additive_indexes_and_native_outbox` preserves all existing records).

### Target Infrastructure Requirements (Operator Action Required Before Go-Live)
- [ ] Populate strong random secrets in `.env` / secret manager (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_MASTER_KEY` 64-char hex, `INBOUND_WEBHOOK_SECRET`, `WEBSITE_WEBHOOK_SECRET`, `CAPTCHA_CHALLENGE_SECRET`).
- [ ] Set `REDIS_ENABLED=true` and verify Redis connectivity + BullMQ worker execution under live container orchestration (`docker compose config -q && docker compose up -d`).
- [ ] Configure external provider credentials required for day-1 go-live (`GEMINI_API_KEY` or `RELAYROUTER_API_KEY`/`OPENAI_API_KEY`, `SMTP_*`, `MS_GRAPH_*`, `WHATSAPP_*`/`META_*`, `CORS_ORIGINS`, `PUBLIC_APP_URL`).
- [ ] Schedule cron execution of `scripts/backup-postgres.sh` against production PostgreSQL and verify restore drill.
