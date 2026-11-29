'use client';

import React from 'react';
import { Calendar, Search, SlidersHorizontal, X } from 'lucide-react';

export function SearchInput({
  value,
  onChange,
  placeholder = 'Rechercher...',
  ariaLabel,
  shortcutHint,
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  shortcutHint?: string;
  className?: string;
}) {
  return (
    <div className={`relative flex items-center min-w-[200px] ${className}`}>
      <Search
        className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-subtle"
        aria-hidden="true"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        className="w-full rounded-control border border-control bg-surface pl-8 pr-8 py-1.5 text-[13px] text-ink placeholder:text-subtle"
      />
      {value ? (
        <button
          type="button"
          aria-label="Effacer la recherche"
          onClick={() => onChange('')}
          className="absolute right-2 inline-flex h-5 w-5 min-h-0 items-center justify-center rounded text-subtle hover:text-ink"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : shortcutHint ? (
        <kbd className="pointer-events-none absolute right-2.5 hidden sm:inline-flex items-center rounded border border-edge bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-muted">
          {shortcutHint}
        </kbd>
      ) : null}
    </div>
  );
}

export function FilterBar({
  children,
  onReset,
  activeCount = 0,
  rightSlot,
  className = '',
}: {
  children: React.ReactNode;
  onReset?: () => void;
  activeCount?: number;
  rightSlot?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-panel border border-edge bg-surface px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 ${className}`}
    >
      <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted pr-1">
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Filtres</span>
        </span>
        {children}
        {activeCount > 0 && onReset && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 rounded-control px-2 py-1 min-h-0 text-xs font-medium text-brand hover:bg-brand-subtle transition-colors"
          >
            <X className="h-3 w-3" aria-hidden="true" />
            <span>Reinitialiser ({activeCount})</span>
          </button>
        )}
      </div>
      {rightSlot && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{rightSlot}</div>
      )}
    </div>
  );
}

function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function DateRangePicker({
  from,
  to,
  onChange,
  compact = false,
}: {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
  compact?: boolean;
}) {
  const applyPreset = (days: number | 'year' | 'all') => {
    if (days === 'all') {
      onChange({ from: '', to: '' });
      return;
    }
    const now = new Date();
    const start = new Date(now);
    if (days === 'year') {
      start.setMonth(0, 1);
    } else {
      start.setDate(now.getDate() - days);
    }
    onChange({ from: formatIsoDate(start), to: formatIsoDate(now) });
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {!compact && (
        <div className="inline-flex items-center rounded-control border border-edge bg-canvas p-0.5 text-[11.5px]">
          {[
            { label: '30J', val: 30 as const },
            { label: '90J', val: 90 as const },
            { label: 'Annee', val: 'year' as const },
            { label: 'Tout', val: 'all' as const },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => applyPreset(preset.val)}
              className="rounded px-2 py-1 min-h-0 font-medium text-muted hover:bg-surface hover:text-ink transition-colors"
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}
      <div className="inline-flex items-center gap-1.5 rounded-control border border-control bg-surface px-2.5 py-1 text-xs text-ink">
        <Calendar className="h-3.5 w-3.5 text-subtle shrink-0" aria-hidden="true" />
        <input
          type="date"
          aria-label="Date debut"
          value={from}
          onChange={(e) => onChange({ from: e.target.value, to })}
          className="border-0 bg-transparent p-0 text-xs text-ink min-h-0 focus:shadow-none"
        />
        <span className="text-subtle">/</span>
        <input
          type="date"
          aria-label="Date fin"
          value={to}
          onChange={(e) => onChange({ from, to: e.target.value })}
          className="border-0 bg-transparent p-0 text-xs text-ink min-h-0 focus:shadow-none"
        />
      </div>
    </div>
  );
}
