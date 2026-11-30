# INNOV MAROC Business OS - Master Enterprise Architecture

## 1. System Scope & Business Model (`https://innov-maroc.com/`)

- **Legal Entity**: Groupe INNOV MAROC - Cabinet multidisciplinaire de formation professionnelle continue, de conseil et d accompagnement.
  - Headquarters: `39 Rue Vouziers, Angle Boulevard Emile Zola, 20300 Casablanca, Maroc`
  - Phone: `+212 522 247 210` | Fax: `+212 522 247 212` | Official WhatsApp: `+212 660 034 951`
  - Email: `contact@innov-maroc.com` | Hours: Monday-Friday, `09:00-18:00`
  - Fiscal Identifiers: `RC 201549` | `ICE 000217736000007` | `IF 1683033` | `Patente 31290724` | `CNSS 8133217`
- **Training & Consulting Taxonomy**:
  - **3 Poles, 46 Training Categories, 1,150 Configurable Programmes**, plus **82 verbatim website checkbox interests** (`46 formation_*` + `36 conseil_*`) from `innov-maroc.com`.
  - **Institutional Funding**: Moroccan `CSF / OFPPT` (Contrats Speciaux de Formation) and `GIAC` advisory dossiers.
  - **Commercial Integrity**: Unlisted tariffs are never invented (`Sur devis`); quotations and offers require explicit human approval; invoices require verified payments before transitioning to `PAID`.

## 2. Complete 21-Domain Operating System

```mermaid
flowchart TD
  subgraph Clients["Enterprise Surfaces (White Light Design System)"]
    StaffWeb["Next.js 15 Internal OS (22 Workspace Routes)"]
    PortalWeb["External Customer Portal (/portal, SHA-256 Token Scoped)"]
    WebForms["innov-maroc.com Forms & External Webhooks"]
  end

  subgraph Backend["NestJS 10.4 Modular API (/api/v1 + Socket.IO /events)"]
    AuthRBAC["Auth, TOTP 2FA, 10 Roles, 35 Permissions & Audit Interceptor"]
    Identity360["Central Customer Identity, CRM & Customer 360"]
    Lifecycle["Acquisition, Website Forms, Appointments & Africa/Casablanca Follow-Up Engine"]
    Comms["Multi-Mailbox Outlook Graph & Multi-Number WhatsApp Cloud"]
    AI["Unified AI Workforce (7 Canonical Agents, Domain RBAC) & RAG KB"]
    Auto["Native Automation Engine (Outbox Bus, Delays, Branches, Registry, Version Snapshots, DLQ)"]
    ERP["Training ERP (Profitability, Cert PDF/Verify), Finance ERP (MAD/TVA/Refunds), Contracts & Docs"]
    Ops["HR, Projects, Attendance, Internal Approvals, Support SLA & Marketing"]
    Exec["CEO Command Center, Loss Prevention Center & Law 09-08 Privacy"]
  end

  subgraph Persistence["Data, Queues & Storage"]
    PG[("PostgreSQL 16 + Prisma ORM (113 Models / 114 SQL Tables / 7 Migrations)")]
    Jobs["BullMQ + Redis (with Durable PostgreSQL Queue Fallback)"]
    Vault["SHA-256 Content Vault + Verified JSON Snapshot Backups"]
  end

  StaffWeb <--> Backend
  PortalWeb <--> Backend
  WebForms --> Backend
  Backend --> PG
  Backend --> Jobs
  Backend --> Vault
```

## 3. Core Architectural Invariants

1. **Single Source of Truth**: Every lead, opportunity, Outlook thread, WhatsApp conversation, appointment, registration, certificate, quotation, invoice, payment, contract, document, and support ticket links to the canonical `Customer` and `CustomerIdentity` graph.
2. **Store-First Zero-Loss Intake**: Inbound website forms (`Restez informe`, `Prendre Rendez-vous`) and webhooks persist an idempotent `AcquisitionEvent` before AI or downstream steps, routing degraded runs to `NEEDS_MANUAL_REVIEW` with zero-duplicate replay.
3. **Human-in-the-Loop Financial & Commercial Safety**: Commercial offers, pricing changes, payment verification, contracts, complaints, and Law 09-08 erasure workflows enforce RBAC approval gates.
4. **Strict External Tenant Isolation (`PortalModule`)**: Customer Portal sessions authenticate via `SHA-256` hashed `PortalAccessToken` headers (`x-portal-token`), scope every SQL `WHERE` clause to `session.customerId`, strip `isInternal: true` ticket notes, and block `INTERNAL` documents.
