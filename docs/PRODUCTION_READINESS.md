# INNOV MAROC OS — Production Readiness Assessment

## 1. Go / Conditional-Go Status: **CONDITIONALLY READY FOR PRODUCTION**
Software architecture, security hardening, atomic PostgreSQL concurrency controls, AI Workforce domain governance, native workflow state-machine durability, frontend-API contract parity, automated CI, and all verification builds/suites (`9/9` API unit suites, `5/5` Web test files, `5/5` E2E suites) pass cleanly on `feat/native-automation-hardening`. Go-live deployment remains **conditional** on supplying target environment secrets, enabling Redis/Docker orchestration, and verifying external provider credentials in staging/production.

---

## 2. Production Pre-Flight Checklist

### Code, Schema & Verification Readiness (Complete)
- [x] `n8n` completely removed (`infra/n8n/` absent, `N8N_AUTOMATION` excluded from integrations, 100% first-party Native Automation Engine).
- [x] Fail-closed startup checks in `NODE_ENV=production` (`JWT_ACCESS_SECRET`, `ENCRYPTION_MASTER_KEY`, webhook HMAC secrets, Graph OAuth state & `clientState`), global `ValidationPipe` (`whitelist: true, forbidNonWhitelisted: true`), Express `trust proxy = 1`, Next.js CSP/HSTS/security headers.
- [x] `7/7` forward-only Prisma migrations applied cleanly (`113` models / `114` SQL tables, zero data loss), including `DocumentCounter`, `AutomationWorkflowVersion`, `REJECTED` workflow execution status, JWT `tokenVersion`, and Law 09-08 SHA-256 indexes.
- [x] End-to-end financial atomicity (`::uuid FOR UPDATE` locks, payment refund workflow, VAT & balance recomputation), Training ERP certificate/attendance guards, `Africa/Casablanca` appointment availability, encrypted backups, and Law 09-08 privacy anonymization.
- [x] `.github/workflows/ci.yml` live (`typecheck`, `lint`, `test`, `build`, `prisma validate`, Postgres `test:e2e`).

### Target Infrastructure & Operator Actions Required Before Production Cutover
- [ ] Populate strong secrets in target `.env` / secret manager (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_MASTER_KEY` 64-char hex, `INBOUND_WEBHOOK_SECRET`, `WEBSITE_WEBHOOK_SECRET`, `WHATSAPP_APP_SECRET` / `META_APP_SECRET`, `MS_GRAPH_WEBHOOK_CLIENT_STATE`, `CAPTCHA_CHALLENGE_SECRET`, `BACKUP_ENCRYPTION_KEY`).
- [ ] Configure `REDIS_ENABLED=true` and `REDIS_PASSWORD` + `CORS_ORIGINS` + `PUBLIC_APP_URL` + external AI/Channel provider keys (`GEMINI_API_KEY` or `RELAYROUTER_API_KEY`/`OPENAI_API_KEY`, `SMTP_*`, `MS_GRAPH_*`, `WHATSAPP_*`).
- [ ] Verify containerized boot via `docker compose config -q && docker compose up -d` (note: `@innov/web` uses Next `output: 'standalone'` in production containers via `node apps/web/.next/standalone/server.js`; locally `pnpm start:web` runs `next start`).
- [ ] Schedule cron runs of `scripts/backup-postgres.sh` with `BACKUP_ENCRYPTION_KEY` and test a full encrypted database restore drill.
