# INNOV MAROC Business OS

Production-grade centralized **Business Operating System** (Enterprise CRM + Training ERP + Commercial Finance + Unified Outlook & WhatsApp Inbox + 10 Specialized AI Agents + Automation Engine) engineered for **Groupe INNOV MAROC** (`https://innov-maroc.com/`, Casablanca).

---

## Verified Business Foundation (`https://innov-maroc.com/`)

- **Headquarters**: 39 Rue Vouziers, Angle Boulevard Emile Zola, 20300 Casablanca, Maroc
- **Contact**: `+212 522 247 210` | Official WhatsApp `+212 660 034 951` | `contact@innov-maroc.com`
- **Legal Identifiers**: `RC 201549` | `ICE 000217736000007` | `IF 1683033` | `Patente 31290724` | `CNSS 8133217`
- **Real Catalogue Taxonomy**:
  - **3 Specialized Poles**: `Multi-disciplinaire` (*Maroc Performance*), `Informatique & Digital` (*Innov Systems*), `Industriel & Technique` (*CPFI Formation*)
  - **46 Training Categories** & **1,150+ real website programmes** seeded with authentic references (`ACL02`, `FC02`, `HYM25`, etc.), durations, objectives, and source URLs (unlisted website prices remain `Sur devis`, never fabricated).
  - **Funding Support**: Moroccan `CSF / OFPPT` and `GIAC` dossier workflows.

---

## Technology Stack

- **Frontend (`apps/web`)**: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, TanStack Query v5, React Hook Form + Zod, PWA (`manifest.webmanifest` + Service Worker), dedicated Mobile Bottom-Bar & Responsive `@container` Tables, Native `<dialog>` Modals, CSS `light-dark()` WCAG AAA Theme Tokens.
- **Backend (`apps/api`)**: NestJS 10, TypeScript, REST `/api/v1` + OpenAPI Swagger (`/api/docs`), Socket.IO Realtime Gateway (`/events`), `helmet`, `@nestjs/throttler`, `bcryptjs` + RFC 6238 TOTP MFA, AES-256-GCM Credential Vault, 10-Role / 27-Permission RBAC.
- **Database (`apps/api/prisma`)**: PostgreSQL 16 + Prisma ORM (`6.5.0`) across **63 normalized relational tables** with migrations and soft deletion.
- **Background Processing**: `BullMQ` + `ioredis` with automatic durable PostgreSQL queue + exponential retry + Dead-Letter Queue (`DEAD_LETTER`) fallback when local Redis is offline.
- **AI System**: Central AI Orchestrator + 10 Specialized Agents grounded on the 8-section verified INNOV MAROC knowledge base, CNDP Law 09-08 PII redaction, and mandatory human approval gates for commercial offers.

---

## Quickstart (Local Development)

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Apply PostgreSQL migrations and seed authentic INNOV MAROC catalogue + RBAC
pnpm db:migrate
pnpm db:seed

# 3. Start Backend API (port 4000) and Frontend Web App (port 3000)
pnpm dev
```

- **Web App**: `http://localhost:3000`
- **REST API**: `http://localhost:4000/api/v1`
- **Swagger OpenAPI**: `http://localhost:4000/api/docs`
- **Initial Owner Bootstrap Account**: `admin@innov-maroc.com` / `InnovMaroc2026!` (override via `INITIAL_ADMIN_PASSWORD` in `.env` and rotate immediately in production).

---

## Running Tests & Verification

```bash
# Backend unit tests (Crypto/MFA, CRM Scoring, AI CNDP/Language, Automation Conditions)
pnpm --filter @innov/api test

# Full-stack PostgreSQL 16 E2E tests (Auth, MFA, RBAC, CRM Merge/360, Training Waitlist/Certs, Finance Verification, AI/Comms, Webhooks, DLQ, Exports)
pnpm --filter @innov/api test:e2e

# Frontend Vitest component & accessibility state tests
pnpm --filter @innov/web test

# Production TypeScript & Bundle Verification
pnpm typecheck && pnpm build
```

---

## Documentation Index

1. [ARCHITECTURE.md](ARCHITECTURE.md)
2. [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)
3. [API_DOCUMENTATION.md](API_DOCUMENTATION.md)
4. [INTEGRATIONS.md](INTEGRATIONS.md)
5. [AI_AGENTS.md](AI_AGENTS.md)
6. [AUTOMATIONS.md](AUTOMATIONS.md)
7. [SECURITY.md](SECURITY.md)
8. [DEPLOYMENT.md](DEPLOYMENT.md)
9. [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md)
10. [DESIGN.md](DESIGN.md)
