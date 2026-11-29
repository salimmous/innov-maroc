'use client';

import React, { useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Award,
  BarChart3,
  Bot,
  Briefcase,
  Building2,
  Calendar,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Columns3,
  CreditCard,
  FileText,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  Mail,
  MoreHorizontal,
  Phone,
  Plus,
  Search,
  Settings,
  Shield,
  TrendingUp,
  UserCheck,
  Users,
  Workflow,
} from 'lucide-react';
import { KPIWidget } from './kpi-widget';
import { EmptyState, ErrorState, LoadingSkeleton } from './states';
import {
  ConfirmDialog,
  ConfirmationDialog,
  ModalDialog,
  SideDrawer,
} from './overlays';
import { StatusBadge } from './status-badge';

export type EnterpriseIconName =
  | 'dashboard'
  | 'workspace'
  | 'crm'
  | 'users'
  | 'building'
  | 'inbox'
  | 'mail'
  | 'phone'
  | 'training'
  | 'calendar'
  | 'certificate'
  | 'finance'
  | 'document'
  | 'growth'
  | 'tasks'
  | 'ai'
  | 'automation'
  | 'chart'
  | 'settings'
  | 'shield'
  | 'alert'
  | 'check'
  | 'columns'
  | 'sort'
  | 'more'
  | 'search'
  | 'plus';

export function EnterpriseIcon({
  name,
  className = 'w-4 h-4 shrink-0',
}: {
  name: EnterpriseIconName;
  className?: string;
}) {
  const props = { className, strokeWidth: 1.75, 'aria-hidden': true as const };
  switch (name) {
    case 'dashboard':
      return <LayoutDashboard {...props} />;
    case 'workspace':
      return <Briefcase {...props} />;
    case 'crm':
      return <Users {...props} />;
    case 'users':
      return <UserCheck {...props} />;
    case 'building':
      return <Building2 {...props} />;
    case 'inbox':
      return <Inbox {...props} />;
    case 'mail':
      return <Mail {...props} />;
    case 'phone':
      return <Phone {...props} />;
    case 'training':
      return <GraduationCap {...props} />;
    case 'calendar':
      return <Calendar {...props} />;
    case 'certificate':
      return <Award {...props} />;
    case 'finance':
      return <CreditCard {...props} />;
    case 'document':
      return <FileText {...props} />;
    case 'growth':
      return <TrendingUp {...props} />;
    case 'tasks':
      return <CheckSquare {...props} />;
    case 'ai':
      return <Bot {...props} />;
    case 'automation':
      return <Workflow {...props} />;
    case 'chart':
      return <BarChart3 {...props} />;
    case 'settings':
      return <Settings {...props} />;
    case 'shield':
      return <Shield {...props} />;
    case 'alert':
      return <AlertTriangle {...props} />;
    case 'check':
      return <Check {...props} />;
    case 'columns':
      return <Columns3 {...props} />;
    case 'sort':
      return <ArrowUpDown {...props} />;
    case 'more':
      return <MoreHorizontal {...props} />;
    case 'search':
      return <Search {...props} />;
    case 'plus':
      return <Plus {...props} />;
    default:
      return <LayoutDashboard {...props} />;
  }
}

export function StatusTag({
  tone = 'neutral',
  label,
}: {
  tone?: 'ok' | 'warn' | 'err' | 'brand' | 'neutral';
  label: string;
}) {
  const styles: Record<string, React.CSSProperties> = {
    ok: {
      backgroundColor: 'var(--status-ok-bg)',
      color: 'var(--status-ok-text)',
      borderColor: 'var(--status-ok-border)',
    },
    warn: {
      backgroundColor: 'var(--status-warn-bg)',
      color: 'var(--status-warn-text)',
      borderColor: 'var(--status-warn-border)',
    },
    err: {
      backgroundColor: 'var(--status-err-bg)',
      color: 'var(--status-err-text)',
      borderColor: 'var(--status-err-border)',
    },
    brand: {
      backgroundColor: 'var(--brand-subtle)',
      color: 'var(--brand-subtle-text)',
      borderColor: '#bfdbfe',
    },
    neutral: {
      backgroundColor: 'var(--bg-canvas)',
      color: 'var(--text-primary)',
      borderColor: 'var(--border-subtle)',
    },
  };
  const prefix: Record<string, string> = {
    ok: '[OK] ',
    warn: '[ATTENTE] ',
    err: '[ALERTE] ',
    brand: '',
    neutral: '',
  };

  return (
    <span
      style={styles[tone]}
      className="inline-flex items-center rounded-tag px-2 py-0.5 text-[11.5px] font-medium tracking-tight border whitespace-nowrap"
    >
      {prefix[tone]}
      {label}
    </span>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-3.5 pb-4 border-b border-edge">
      <div className="space-y-1 min-w-0">
        {eyebrow && (
          <p className="text-[11.5px] font-medium tracking-wide text-muted">
            {eyebrow}
          </p>
        )}
        <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-tight text-ink leading-tight">
          {title}
        </h1>
        {description && (
          <p className="text-[13px] sm:text-[13.5px] text-muted max-w-3xl leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </header>
  );
}

export const KpiMetricCard = KPIWidget;
export const SkeletonRows = LoadingSkeleton;
export { ModalDialog, ConfirmDialog, ConfirmationDialog, SideDrawer, StatusBadge };

export function DataStateView({
  loading,
  error,
  empty,
  loadingText = 'Chargement des donnees en cours...',
  skeletonRows = 4,
  emptyTitle = 'Aucun enregistrement trouve',
  emptyDescription = 'Creez un premier element ou modifiez les filtres actifs.',
  emptyActionLabel,
  onEmptyAction,
  onRetry,
  children,
}: {
  loading: boolean;
  error?: Error | string | null;
  empty?: boolean;
  loadingText?: string;
  skeletonRows?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  onRetry?: () => void;
  children: React.ReactNode;
}) {
  if (loading) {
    return <LoadingSkeleton rows={Math.max(1, skeletonRows)} label={loadingText} />;
  }

  if (error) {
    const message = typeof error === 'string' ? error : error.message;
    return <ErrorState message={message} onRetry={onRetry} />;
  }

  if (empty) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        actionLabel={emptyActionLabel}
        onAction={onEmptyAction}
      />
    );
  }

  return <>{children}</>;
}

export function PaginationBar({
  meta,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  meta?: {
    total?: number;
    page?: number;
    pageSize?: number;
    totalPages?: number;
    hasNextPage?: boolean;
    hasPreviousPage?: boolean;
  };
  page: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
}) {
  const total = meta?.total ?? 0;
  const totalPages = meta?.totalPages ?? 1;
  if (total === 0) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-edge bg-surface px-4 py-2.5 text-xs text-muted">
      <div className="flex items-center gap-3">
        <span className="tabular-nums">
          Lignes <strong className="font-semibold text-ink">{start}-{end}</strong> sur{' '}
          <strong className="font-semibold text-ink">{total}</strong> (Page {page}/{totalPages})
        </span>
        {onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5">
            <span>Par page:</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="rounded-control border border-control bg-surface px-2 py-1 text-xs text-ink"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
            </select>
          </label>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="inline-flex items-center gap-1 rounded-control border border-control bg-surface px-2.5 py-1 font-medium text-ink disabled:opacity-40 hover:bg-canvas transition-colors"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Precedent</span>
        </button>
        <button
          type="button"
          disabled={!meta?.hasNextPage}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 rounded-control border border-control bg-surface px-2.5 py-1 font-medium text-ink disabled:opacity-40 hover:bg-canvas transition-colors"
        >
          <span>Suivant</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function ResponsiveTable({
  caption,
  headers,
  children,
}: {
  caption: string;
  headers: string[];
  children: React.ReactNode;
}) {
  const captionId = useId();
  return (
    <div
      tabIndex={0}
      role="region"
      aria-labelledby={captionId}
      className="table-region rounded-panel border border-edge bg-surface"
    >
      <table className="responsive-ledger-table">
        <caption id={captionId} className="sr-only">
          {caption}
        </caption>
        <thead>
          <tr className="text-left">
            {headers.map((h) => (
              <th key={h} scope="col" className="px-3.5 py-2.5 whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-edge">{children}</tbody>
      </table>
    </div>
  );
}

export interface EnterpriseColumn<T = any> {
  key: string;
  header: string;
  sortable?: boolean;
  sortType?: 'text' | 'number';
  getSortValue?: (row: T) => string | number;
  defaultHidden?: boolean;
  hideable?: boolean;
  render: (row: T) => React.ReactNode;
}

const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

export function EnterpriseDataTable<T extends { id: string }>({
  caption,
  rows,
  columns,
  selectable = false,
  selectedIds = [],
  onSelectionChange,
  bulkActions,
  toolbarSlot,
}: {
  caption: string;
  rows: T[];
  columns: EnterpriseColumn<T>[];
  selectable?: boolean;
  selectedIds?: string[];
  onSelectionChange?: (nextIds: string[]) => void;
  bulkActions?: React.ReactNode;
  toolbarSlot?: React.ReactNode;
}) {
  const captionId = useId();
  const popoverId = `cols-${useId().replace(/:/g, '')}`;

  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'ascending' | 'descending'>('ascending');
  const [sortAnnouncement, setSortAnnouncement] = useState('');
  const [hiddenKeys, setHiddenKeys] = useState<string[]>(() =>
    columns.filter((c) => c.defaultHidden).map((c) => c.key),
  );

  const visibleColumns = useMemo(
    () => columns.filter((c) => !hiddenKeys.includes(c.key)),
    [columns, hiddenKeys],
  );

  const sortedRows = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col || !col.sortable) return rows;
    const factor = sortDir === 'ascending' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = col.getSortValue ? col.getSortValue(a) : (a as any)[col.key] ?? '';
      const vb = col.getSortValue ? col.getSortValue(b) : (b as any)[col.key] ?? '';
      if (col.sortType === 'number') {
        return factor * (Number(va || 0) - Number(vb || 0));
      }
      return factor * collator.compare(String(va ?? ''), String(vb ?? ''));
    });
  }, [rows, sortKey, sortDir, columns]);

  const handleSort = (col: EnterpriseColumn<T>) => {
    const nextDir: 'ascending' | 'descending' =
      sortKey === col.key && sortDir === 'ascending' ? 'descending' : 'ascending';
    setSortKey(col.key);
    setSortDir(nextDir);
    setSortAnnouncement(
      `Trie par ${col.header}, ordre ${nextDir === 'ascending' ? 'croissant' : 'decroissant'}, ${rows.length} lignes`,
    );
  };

  const hideableColumns = columns.filter((c) => c.hideable !== false);
  const allSelected =
    selectable && sortedRows.length > 0 && sortedRows.every((r) => selectedIds.includes(r.id));

  return (
    <div className="space-y-2.5">
      {(toolbarSlot || hideableColumns.length > 1 || (selectable && selectedIds.length > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            {selectable && selectedIds.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 rounded-control border border-blue-200 bg-brand-subtle px-3 py-1.5 text-xs">
                <span className="font-semibold text-brand-subtle-ink tabular-nums">
                  {selectedIds.length} selectionne(s)
                </span>
                {bulkActions}
                <button
                  type="button"
                  onClick={() => onSelectionChange?.([])}
                  className="text-muted underline hover:text-ink min-h-0 py-0.5"
                >
                  Deselectionner
                </button>
              </div>
            ) : (
              toolbarSlot
            )}
          </div>

          {hideableColumns.length > 1 && (
            <div>
              <button
                type="button"
                popoverTarget={popoverId}
                className="inline-flex items-center gap-1.5 rounded-control border border-control bg-surface px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-canvas transition-colors"
              >
                <Columns3 className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                <span>
                  Colonnes ({visibleColumns.length}/{columns.length})
                </span>
              </button>
              <div
                id={popoverId}
                {...({ popover: 'auto' } as any)}
                className="anchored-panel space-y-1"
              >
                <p className="text-[11px] font-semibold text-muted px-2 py-1 border-b border-edge">
                  Colonnes affichees
                </p>
                {hideableColumns.map((col) => {
                  const checked = !hiddenKeys.includes(col.key);
                  return (
                    <label
                      key={col.key}
                      className="flex items-center gap-2 px-2 py-1.5 rounded-tag hover:bg-canvas text-xs text-ink cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={checked && visibleColumns.length <= 2}
                        onChange={(e) => {
                          setHiddenKeys((prev) =>
                            e.target.checked
                              ? prev.filter((k) => k !== col.key)
                              : [...prev, col.key],
                          );
                        }}
                      />
                      <span>{col.header}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <div role="status" className="sr-status-live">
        {sortAnnouncement}
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        className="table-region rounded-panel border border-edge bg-surface"
      >
        <table className="responsive-ledger-table">
          <caption id={captionId} className="sr-only">
            {caption}
          </caption>
          <thead>
            <tr className="text-left">
              {selectable && (
                <th scope="col" className="px-3 py-2.5 w-9">
                  <input
                    type="checkbox"
                    aria-label="Selectionner toutes les lignes visibles"
                    checked={allSelected}
                    onChange={(e) => {
                      if (!onSelectionChange) return;
                      if (e.target.checked) {
                        onSelectionChange(
                          Array.from(
                            new Set([...selectedIds, ...sortedRows.map((r) => r.id)]),
                          ),
                        );
                      } else {
                        const visibleSet = new Set(sortedRows.map((r) => r.id));
                        onSelectionChange(selectedIds.filter((id) => !visibleSet.has(id)));
                      }
                    }}
                  />
                </th>
              )}
              {visibleColumns.map((col) => {
                const isSorted = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    {...(isSorted ? { 'aria-sort': sortDir } : {})}
                    className={col.sortable ? 'whitespace-nowrap' : 'px-3.5 py-2.5 whitespace-nowrap'}
                  >
                    {col.sortable ? (
                      <button type="button" onClick={() => handleSort(col)}>
                        <span>{col.header}</span>
                        <ArrowUpDown
                          className="w-3.5 h-3.5 sort-indicator shrink-0"
                          aria-hidden="true"
                        />
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-edge">
            {sortedRows.map((row) => (
              <tr key={row.id}>
                {selectable && (
                  <td data-label="Selection" className="px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label={`Selectionner la ligne ${row.id}`}
                      checked={selectedIds.includes(row.id)}
                      onChange={(e) => {
                        if (!onSelectionChange) return;
                        onSelectionChange(
                          e.target.checked
                            ? [...selectedIds, row.id]
                            : selectedIds.filter((id) => id !== row.id),
                        );
                      }}
                    />
                  </td>
                )}
                {visibleColumns.map((col) => (
                  <td key={col.key} data-label={col.header}>
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export const DataTable = EnterpriseDataTable;

export function formatMad(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return 'Sur devis';
  const num = Number(value);
  if (Number.isNaN(num)) return 'Sur devis';
  return `${new Intl.NumberFormat('fr-MA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num)} MAD`;
}
