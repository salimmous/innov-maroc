'use client';

import React from 'react';
import Link from 'next/link';
import {
  Building2,
  Check,
  Clock,
  Mail,
  Phone,
  X,
} from 'lucide-react';
import { BadgeTone, StatusBadge } from './status-badge';
import { UserAvatar } from './user-avatar';

export function CustomerCard({
  id,
  name,
  company,
  email,
  phone,
  status,
  statusTone = 'neutral',
  owner,
  tags = [],
  href,
}: {
  id?: string;
  name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  status?: string;
  statusTone?: BadgeTone;
  owner?: string | null;
  tags?: string[];
  href?: string;
}) {
  const target = href || (id ? `/crm/customers/${id}` : undefined);
  return (
    <div className="rounded-panel border border-edge bg-surface p-4 space-y-3 hover:border-control transition-colors">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <UserAvatar name={name} size="md" />
          <div className="min-w-0">
            {target ? (
              <Link
                href={target}
                className="text-[14px] font-semibold text-ink hover:text-brand hover:underline truncate block"
              >
                {name}
              </Link>
            ) : (
              <p className="text-[14px] font-semibold text-ink truncate">{name}</p>
            )}
            {company && (
              <p className="text-xs text-muted inline-flex items-center gap-1 truncate">
                <Building2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{company}</span>
              </p>
            )}
          </div>
        </div>
        {status && <StatusBadge tone={statusTone} label={status} />}
      </div>

      <div className="space-y-1 text-xs text-muted">
        {email && (
          <p className="inline-flex items-center gap-1.5 truncate w-full">
            <Mail className="h-3.5 w-3.5 text-subtle shrink-0" aria-hidden="true" />
            <span className="truncate">{email}</span>
          </p>
        )}
        {phone && (
          <p className="inline-flex items-center gap-1.5 truncate w-full">
            <Phone className="h-3.5 w-3.5 text-subtle shrink-0" aria-hidden="true" />
            <span className="tabular-nums">{phone}</span>
          </p>
        )}
      </div>

      {(owner || tags.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-edge/70">
          <div className="flex flex-wrap items-center gap-1">
            {tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="rounded-tag border border-edge bg-canvas px-1.5 py-0.5 text-[11px] text-muted"
              >
                {tag}
              </span>
            ))}
          </div>
          {owner && <span className="text-[11px] text-muted">Owner: {owner}</span>}
        </div>
      )}
    </div>
  );
}

export interface TimelineEntry {
  id: string;
  title: string;
  description?: string | null;
  timestamp: string;
  category?: string;
  tone?: BadgeTone;
  actor?: string | null;
  meta?: string | null;
}

export function ActivityTimeline({
  items,
  emptyText = 'Aucune activite enregistree pour cet element.',
}: {
  items: TimelineEntry[];
  emptyText?: string;
}) {
  if (!items.length) {
    return (
      <p className="text-xs text-muted py-4">{emptyText}</p>
    );
  }
  return (
    <ol className="relative space-y-3 m-0 p-0 list-none before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-px before:bg-edge">
      {items.map((entry) => (
        <li key={entry.id} className="relative pl-8">
          <span
            aria-hidden="true"
            className="absolute left-[7px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-brand"
          />
          <div className="rounded-control border border-edge bg-surface p-3 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-[13px] font-medium text-ink">
                  {entry.title}
                </span>
                {entry.category && (
                  <StatusBadge
                    tone={entry.tone || 'neutral'}
                    label={entry.category}
                    dot={false}
                  />
                )}
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-subtle tabular-nums shrink-0">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {entry.timestamp}
              </span>
            </div>
            {entry.description && (
              <p className="text-xs text-muted whitespace-pre-wrap leading-relaxed">
                {entry.description}
              </p>
            )}
            {(entry.actor || entry.meta) && (
              <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-subtle">
                {entry.actor && <span>Par {entry.actor}</span>}
                {entry.meta && <span>{entry.meta}</span>}
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function DetailPanel({
  title,
  subtitle,
  action,
  fields,
  children,
  className = '',
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  fields?: Array<{ label: string; value: React.ReactNode }>;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-panel border border-edge bg-surface p-4 space-y-3 ${className}`}
    >
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-edge">
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
          {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {fields && fields.length > 0 && (
        <dl className="space-y-2 m-0 text-[13px]">
          {fields.map((f) => (
            <div
              key={f.label}
              className="flex items-start justify-between gap-3 py-1 border-b border-edge/50 last:border-b-0"
            >
              <dt className="text-xs text-muted shrink-0">{f.label}</dt>
              <dd className="text-xs font-medium text-ink text-right m-0 min-w-0 break-words">
                {f.value || '-'}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </section>
  );
}

export function ChartContainer({
  title,
  subtitle,
  legend,
  action,
  children,
  className = '',
}: {
  title: string;
  subtitle?: string;
  legend?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-panel border border-edge bg-surface p-5 space-y-4 ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
          {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {legend}
          {action}
        </div>
      </div>
      <div>{children}</div>
    </section>
  );
}

export interface ApprovalItem {
  id: string;
  title: string;
  subtitle?: string;
  category?: string;
  timestamp?: string;
  href?: string;
}

export function ApprovalPanel({
  title = 'Approbations en attente',
  items,
  onApprove,
  onReject,
  busyId,
  emptyText = 'Aucune approbation en attente.',
}: {
  title?: string;
  items: ApprovalItem[];
  onApprove?: (id: string) => void;
  onReject?: (id: string) => void;
  busyId?: string | null;
  emptyText?: string;
}) {
  return (
    <section className="rounded-panel border border-edge bg-surface p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-edge">
        <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
        <StatusBadge
          tone={items.length > 0 ? 'warning' : 'success'}
          label={`${items.length} en attente`}
        />
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted py-2">{emptyText}</p>
      ) : (
        <ul className="space-y-2 m-0 p-0 list-none">
          {items.map((item) => (
            <li
              key={item.id}
              className="rounded-control border border-edge bg-canvas/60 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-ink truncate">
                    {item.title}
                  </span>
                  {item.category && (
                    <StatusBadge tone="brand" label={item.category} dot={false} />
                  )}
                </div>
                {item.subtitle && (
                  <p className="text-xs text-muted truncate">{item.subtitle}</p>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {onApprove && (
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => onApprove(item.id)}
                    className="inline-flex items-center gap-1 rounded-control bg-brand hover:bg-brand-hover px-2.5 py-1 min-h-0 text-xs font-medium text-white disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Approuver</span>
                  </button>
                )}
                {onReject && (
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => onReject(item.id)}
                    className="inline-flex items-center gap-1 rounded-control border border-control bg-surface hover:bg-status-err-bg hover:text-status-err-ink px-2.5 py-1 min-h-0 text-xs font-medium text-ink disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Rejeter</span>
                  </button>
                )}
                {item.href && (
                  <Link
                    href={item.href}
                    className="rounded-control border border-edge bg-surface hover:bg-elevated px-2.5 py-1 min-h-0 text-xs font-medium text-ink"
                  >
                    Examiner
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
