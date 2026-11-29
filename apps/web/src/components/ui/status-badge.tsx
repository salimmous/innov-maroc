'use client';

import React from 'react';

export type BadgeTone =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'brand'
  | 'neutral'
  | 'ok'
  | 'warn'
  | 'err';

const TONE_MAP: Record<
  BadgeTone,
  { bg: string; text: string; border: string; dot: string }
> = {
  success: {
    bg: 'bg-status-ok-bg',
    text: 'text-status-ok-ink',
    border: 'border-status-ok-edge',
    dot: 'bg-status-ok',
  },
  ok: {
    bg: 'bg-status-ok-bg',
    text: 'text-status-ok-ink',
    border: 'border-status-ok-edge',
    dot: 'bg-status-ok',
  },
  warning: {
    bg: 'bg-status-warn-bg',
    text: 'text-status-warn-ink',
    border: 'border-status-warn-edge',
    dot: 'bg-status-warn',
  },
  warn: {
    bg: 'bg-status-warn-bg',
    text: 'text-status-warn-ink',
    border: 'border-status-warn-edge',
    dot: 'bg-status-warn',
  },
  danger: {
    bg: 'bg-status-err-bg',
    text: 'text-status-err-ink',
    border: 'border-status-err-edge',
    dot: 'bg-status-err',
  },
  err: {
    bg: 'bg-status-err-bg',
    text: 'text-status-err-ink',
    border: 'border-status-err-edge',
    dot: 'bg-status-err',
  },
  info: {
    bg: 'bg-status-info-bg',
    text: 'text-status-info-ink',
    border: 'border-status-info-edge',
    dot: 'bg-status-info',
  },
  brand: {
    bg: 'bg-brand-subtle',
    text: 'text-brand-subtle-ink',
    border: 'border-blue-200',
    dot: 'bg-brand',
  },
  neutral: {
    bg: 'bg-canvas',
    text: 'text-ink',
    border: 'border-edge',
    dot: 'bg-subtle',
  },
};

export function StatusBadge({
  tone = 'neutral',
  label,
  dot = true,
  className = '',
}: {
  tone?: BadgeTone;
  label: string;
  dot?: boolean;
  className?: string;
}) {
  const palette = TONE_MAP[tone] || TONE_MAP.neutral;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-tag border px-2 py-0.5 text-[11.5px] font-medium leading-4 whitespace-nowrap ${palette.bg} ${palette.text} ${palette.border} ${className}`}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 rounded-full shrink-0 ${palette.dot}`}
        />
      )}
      <span>{label}</span>
    </span>
  );
}
