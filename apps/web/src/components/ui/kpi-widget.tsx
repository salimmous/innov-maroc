'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { BadgeTone, StatusBadge } from './status-badge';

export function KPIWidget({
  label,
  value,
  subtext,
  comparison,
  trend,
  tone,
  badgeLabel,
  icon,
  href,
  onAction,
  actionLabel,
  className = '',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  comparison?: string;
  trend?: 'up' | 'down' | 'flat';
  tone?: BadgeTone;
  badgeLabel?: string;
  icon?: React.ReactNode;
  href?: string;
  onAction?: () => void;
  actionLabel?: string;
  className?: string;
}) {
  const trendColor =
    trend === 'up'
      ? 'text-status-ok-ink bg-status-ok-bg border-status-ok-edge'
      : trend === 'down'
        ? 'text-status-err-ink bg-status-err-bg border-status-err-edge'
        : 'text-muted bg-canvas border-edge';

  return (
    <div
      className={`rounded-panel border border-edge bg-surface p-4 flex flex-col justify-between gap-2.5 transition-colors hover:border-control ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {icon && (
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-control border border-edge bg-canvas text-muted shrink-0">
              {icon}
            </span>
          )}
          <span className="text-[12.5px] font-medium text-muted truncate">
            {label}
          </span>
        </div>
        {badgeLabel && <StatusBadge tone={tone || 'neutral'} label={badgeLabel} />}
      </div>

      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[22px] sm:text-2xl font-semibold tracking-tight text-ink tabular-nums leading-tight">
          {value}
        </p>
        {comparison && (
          <span
            className={`inline-flex items-center gap-0.5 rounded-tag border px-1.5 py-0.5 text-[11px] font-medium tabular-nums shrink-0 ${trendColor}`}
          >
            {trend === 'up' && <ArrowUpRight className="h-3 w-3" aria-hidden="true" />}
            {trend === 'down' && <ArrowDownRight className="h-3 w-3" aria-hidden="true" />}
            {trend === 'flat' && <Minus className="h-3 w-3" aria-hidden="true" />}
            <span>{comparison}</span>
          </span>
        )}
      </div>

      {(subtext || href || onAction) && (
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-edge/60 text-[12px]">
          {subtext ? (
            <span className="text-muted truncate">{subtext}</span>
          ) : (
            <span />
          )}
          {href && (
            <Link
              href={href}
              className="font-medium text-brand hover:text-brand-hover hover:underline min-h-0 py-0.5 shrink-0"
            >
              {actionLabel || 'Voir'}
            </Link>
          )}
          {!href && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="font-medium text-brand hover:text-brand-hover hover:underline min-h-0 py-0.5 shrink-0"
            >
              {actionLabel || 'Filtrer'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
