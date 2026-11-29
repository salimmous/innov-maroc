# DESIGN.md - INNOV MAROC Business OS (Light Enterprise Edition)

## Brand & Product Identity
- Product: INNOV MAROC Business OS - CEO Business Command Center, Enterprise CRM, Training ERP, Commercial Finance, Unified Communications, AI & Automation Platform
- Headquarters: 39 Rue Vouziers, Angle Boulevard Emile Zola, 20300 Casablanca, Maroc
- Audience: Company Director (CEO), Department Managers, Commercial Advisors, Training Managers, Finance Controllers, Operations Staff
- Design References: Linear (light workspace precision), Attio CRM (clean tabular density), Stripe Dashboard (crisp white KPI hierarchy), HubSpot Enterprise (structured Customer 360)
- Design Read: Reading this as a proactive CEO Business Operating System for Moroccan B2B training and consulting leadership, in a crisp white-and-slate enterprise ledger language, dial ENERGY 1 / RHYTHM 2 / MOTION 1.
- Dial: ENERGY 1 / RHYTHM 2 / MOTION 1

## Unified Light / White Enterprise Palette (Contrast-Verified)
- Application Canvas (`--bg-canvas`): `#F8FAFC` (very light cool grey workspace ground)
- Primary Surface & Sidebar (`--bg-surface`): `#FFFFFF` (pure white sidebar, KPI cards, table surfaces, and dialogs)
- Subtle Header & Hover Surface (`--bg-elevated`): `#F1F5F9` (table headers, active row hover, muted toolbar wells)
- Primary Text (`--text-primary`): `#0F172A` (deep navy slate, 17.4:1 on `#F8FAFC`, 18.8:1 on `#FFFFFF` - WCAG AAA)
- Secondary Text (`--text-secondary`): `#475569` (professional slate, 7.58:1 on `#FFFFFF` - WCAG AAA)
- Structural Hairline Border (`--border-subtle`): `#E2E8F0` (clean 1px panel, sidebar, and table row dividers)
- Interactive Control Border (`--border-control`): `#64748B` (4.76:1 on `#FFFFFF` - exceeds WCAG 1.4.11 3:1 non-text contrast)
- Restrained Enterprise Blue Accent:
  - Primary Action (`--brand-bg`): `#0F4C81` (deep institutional blue) with `#FFFFFF` text (`--brand-text`, 8.92:1 contrast - WCAG AAA)
  - Subtle Active Surface (`--brand-subtle`): `#EFF6FF` with `#1E3A8A` / `#0F172A` ink and `3px` `#0F4C81` indicator bar
- Subtle Elevation (`--shadow-card`): `0 1px 2px 0 rgba(15, 23, 42, 0.04)` paired with explicit `1px solid var(--border-subtle)` so boundaries never rely on shadow alone
- Semantic Status Pairs (always paired with text prefix/icon, never color-only):
  - Positive / Verified / Active: `#14532D` ink on `#F0FDF4` surface (`#BBF7D0` border)
  - Attention / Pending / SLA Warning: `#78350F` ink on `#FFFBEB` surface (`#FDE68A` border)
  - Critical / Overdue / Error: `#7F1D1D` ink on `#FEF2F2` surface (`#FECACA` border)

## Typography & Information Hierarchy
- Primary Sans: `IBM Plex Sans` (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`)
- Tabular Monospace: `IBM Plex Mono` (`font-variant-numeric: tabular-nums`) strictly for reference numbers (`LD-`, `DEV-`, `FAC-`, `PAY-`, `REC-`, `CERT-`), MAD amounts, percentages, ICE/RC fiscal codes, and timestamps
- Hierarchy Rules:
  - Cards strictly for executive KPIs, proactive alerts, and concise summaries
  - Data-dense sortable/filterable/customizable tables for operational records
  - Clean multi-series SVG bar/funnel charts for trends and comparisons
  - Chronological timelines for company and Customer 360 activity

## Written Design Decisions (R-31 Log)
- Why pure white sidebar (`#FFFFFF`) on `#F8FAFC` canvas: Establishes immediate Linear/Attio-grade executive clarity, eliminates heavy dark chrome, and focuses visual weight on operational signals.
- Why `#0F4C81` restrained blue accent: Projects institutional credibility for Moroccan corporate B2B clients while maintaining 8.92:1 AAA text contrast without neon or gradient decoration.
- Why 9-section business-oriented sidebar: Mirrors how a company director delegates across Overview, Customer Management, Communication, Training Operations, Finance, Growth, Operations, Intelligence, and Administration.
- Why proactive Action Center above passive charts: Surfaces SLA breaches, unanswered customers, overdue invoices, approaching sessions, and pending AI approvals in the first viewport.
- Why radius scale (`4px` tags, `6px` controls, `8px` panels) and `1px` borders: Keeps dense enterprise tables sharp and aligned without oversized cards or pill-shaped slop.
