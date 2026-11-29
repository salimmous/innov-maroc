'use client';

import React from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';
import { StatusBadge } from './status-badge';

export function LoadingSkeleton({
  rows = 5,
  label = 'Chargement des donnees en cours...',
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-panel border border-edge bg-surface p-5 space-y-3.5"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-muted">{label}</span>
      </div>
      <progress aria-label={label} className="enterprise-progress" />
      <div className="space-y-2 pt-1" aria-hidden="true">
        {Array.from({ length: rows }).map((_, idx) => (
          <div
            key={idx}
            className="grid grid-cols-12 gap-3 rounded-control border border-edge/80 bg-canvas/70 px-3.5 py-2.5"
          >
            <div className="h-3 rounded bg-elevated col-span-3" />
            <div className="h-3 rounded bg-elevated col-span-5" />
            <div className="h-3 rounded bg-elevated col-span-2" />
            <div className="h-3 rounded bg-elevated col-span-2" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ErrorState({
  title = 'Impossible de charger les donnees',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-panel border border-status-err-edge bg-surface p-5 space-y-3"
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-control bg-status-err-bg text-status-err shrink-0">
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="danger" label="Erreur" />
            <h3 className="text-sm font-semibold text-ink">{title}</h3>
          </div>
          <p className="text-xs sm:text-sm text-muted">{message}</p>
        </div>
      </div>
      {onRetry && (
        <div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-brand-ink transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reessayer la requete</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title = 'Aucun enregistrement trouve',
  description = 'Creez un premier element ou ajustez les filtres actifs pour afficher des resultats.',
  actionLabel,
  onAction,
  secondaryAction,
}: {
  icon?: React.ReactNode;
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryAction?: React.ReactNode;
}) {
  return (
    <div className="rounded-panel border border-edge bg-surface px-6 py-8 flex flex-col items-start gap-3">
      <span className="inline-flex h-9 w-9 items-center justify-center rounded-control border border-edge bg-canvas text-muted">
        {icon || <Inbox className="h-4 w-4" aria-hidden="true" />}
      </span>
      <div className="space-y-1 max-w-lg">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="text-xs sm:text-[13px] text-muted">{description}</p>
      </div>
      {(actionLabel && onAction) || secondaryAction ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-brand-ink transition-colors"
            >
              {actionLabel}
            </button>
          )}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}
