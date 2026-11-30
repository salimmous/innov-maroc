'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Building2,
  CheckSquare,
  FileText,
  GraduationCap,
  Inbox,
  Plus,
  Search,
  User,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { EnterpriseIcon } from '@/components/ui/primitives';
import { NavItemSpec, QUICK_CREATE_ACTIONS } from './nav-config';

interface PaletteEntry {
  id: string;
  label: string;
  subtitle?: string;
  group: string;
  href: string;
  icon: React.ReactNode;
}

export function GlobalSearch({
  onOpenPalette,
}: {
  onOpenPalette: (initialQuery?: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpenPalette()}
      aria-label="Recherche globale dans INNOV MAROC OS (Cmd+K)"
      className="w-full max-w-md rounded-control border border-edge bg-canvas hover:bg-surface hover:border-control px-3 py-1.5 min-h-[34px] text-left text-[13px] text-muted transition-colors flex items-center justify-between gap-2"
    >
      <span className="inline-flex items-center gap-2 min-w-0 truncate">
        <Search className="h-3.5 w-3.5 text-subtle shrink-0" aria-hidden="true" />
        <span className="truncate">
          Rechercher clients, societes, factures, formations...
        </span>
      </span>
      <kbd className="hidden sm:inline-flex items-center rounded border border-edge bg-surface px-1.5 py-0.5 font-mono text-[10.5px] text-muted shrink-0">
        ⌘K
      </kbd>
    </button>
  );
}

export function CommandPalette({
  open,
  onClose,
  navItems,
}: {
  open: boolean;
  onClose: () => void;
  navItems: Array<NavItemSpec & { categoryLabel: string }>;
}) {
  const router = useRouter();
  const { hasPermission } = useAuth();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();

  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 200);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setTimeout(() => inputRef.current?.focus(), 20);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = '';
      setQuery('');
      setDebounced('');
      setActiveIndex(0);
      onClose();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  const liveSearchQuery = useQuery({
    queryKey: ['global-command-search', debounced],
    enabled: open && debounced.length >= 2,
    queryFn: async () => {
      const q = encodeURIComponent(debounced);
      const empty = Promise.resolve({ success: true, data: [] as any[] });
      const canCrm = hasPermission('crm:read');
      const canFinance = hasPermission('finance:read');
      const canTraining = hasPermission('training:read');
      const canTasks = hasPermission('tasks:read');
      const canDocs = hasPermission('documents:read');
      const [customers, companies, leads, invoices, programmes, tasks, documents] =
        await Promise.allSettled([
          canCrm ? apiFetch<any[]>(`/crm/customers?search=${q}&page=1&pageSize=4`) : empty,
          canCrm ? apiFetch<any[]>(`/crm/companies?search=${q}&page=1&pageSize=4`) : empty,
          canCrm ? apiFetch<any[]>(`/crm/leads?search=${q}&page=1&pageSize=4`) : empty,
          canFinance ? apiFetch<any[]>(`/finance/invoices?search=${q}&page=1&pageSize=4`) : empty,
          canTraining ? apiFetch<any[]>(`/training/programmes?search=${q}&page=1&pageSize=4`) : empty,
          canTasks ? apiFetch<any[]>(`/tasks?search=${q}`) : empty,
          canDocs ? apiFetch<any[]>(`/documents?search=${q}`) : empty,
        ]);

      const extract = (res: PromiseSettledResult<any>) =>
        res.status === 'fulfilled' && Array.isArray(res.value?.data)
          ? res.value.data
          : [];

      const lower = debounced.toLowerCase();
      return {
        customers: extract(customers),
        companies: extract(companies),
        leads: extract(leads),
        invoices: extract(invoices),
        programmes: extract(programmes),
        tasks: extract(tasks)
          .filter((t: any) =>
            `${t.title || ''} ${t.description || ''}`.toLowerCase().includes(lower),
          )
          .slice(0, 4),
        documents: extract(documents)
          .filter((d: any) =>
            `${d.title || ''} ${d.filename || d.fileName || ''}`.toLowerCase().includes(lower),
          )
          .slice(0, 4),
      };
    },
  });

  const entries: PaletteEntry[] = useMemo(() => {
    const list: PaletteEntry[] = [];
    const q = query.trim().toLowerCase();

    if (liveSearchQuery.data && debounced.length >= 2) {
      const d = liveSearchQuery.data;
      d.customers.forEach((c: any) =>
        list.push({
          id: `cust-${c.id}`,
          label: c.displayName || c.name || c.company?.name || c.customerCode,
          subtitle: `${c.customerCode || ''} ${c.billingEmail || c.email || c.company?.city || ''}`.trim(),
          group: 'Clients',
          href: `/crm/customers/${c.id}`,
          icon: <User className="h-4 w-4 text-brand" aria-hidden="true" />,
        }),
      );
      d.companies.forEach((co: any) =>
        list.push({
          id: `comp-${co.id}`,
          label: co.name,
          subtitle: co.city || co.ice || 'Societe B2B',
          group: 'Societes',
          href: '/crm?tab=companies',
          icon: <Building2 className="h-4 w-4 text-muted" aria-hidden="true" />,
        }),
      );
      d.leads.forEach((l: any) =>
        list.push({
          id: `lead-${l.id}`,
          label: l.fullName || l.companyName || l.reference,
          subtitle: `${l.status || ''} ${l.email || ''}`.trim(),
          group: 'Leads',
          href: '/crm?tab=leads',
          icon: <Inbox className="h-4 w-4 text-status-warn" aria-hidden="true" />,
        }),
      );
      d.invoices.forEach((inv: any) =>
        list.push({
          id: `inv-${inv.id}`,
          label: inv.reference || inv.invoiceNumber || 'Facture',
          subtitle: `${inv.status || ''} - ${inv.totalTtc ?? inv.totalMad ?? 0} MAD`,
          group: 'Factures',
          href: '/sales?tab=invoices',
          icon: <FileText className="h-4 w-4 text-status-ok" aria-hidden="true" />,
        }),
      );
      d.programmes.forEach((p: any) =>
        list.push({
          id: `prog-${p.id}`,
          label: p.title,
          subtitle: p.reference || p.code || p.category?.name || 'Programme Formation',
          group: 'Formations',
          href: '/training?tab=catalogue',
          icon: <GraduationCap className="h-4 w-4 text-status-info" aria-hidden="true" />,
        }),
      );
      d.tasks.forEach((t: any) =>
        list.push({
          id: `task-${t.id}`,
          label: t.title,
          subtitle: t.status || 'Tache',
          group: 'Taches',
          href: '/tasks?view=list',
          icon: <CheckSquare className="h-4 w-4 text-muted" aria-hidden="true" />,
        }),
      );
      d.documents.forEach((doc: any) =>
        list.push({
          id: `doc-${doc.id}`,
          label: doc.title || doc.filename || doc.fileName,
          subtitle: doc.category || 'Document',
          group: 'Documents',
          href: '/documents',
          icon: <FileText className="h-4 w-4 text-muted" aria-hidden="true" />,
        }),
      );
    }

    const matchedActions = QUICK_CREATE_ACTIONS.filter(
      (a) =>
        (!a.permission || hasPermission(a.permission)) &&
        (!q || a.label.toLowerCase().includes(q) || a.category.toLowerCase().includes(q)),
    );
    matchedActions.forEach((a) =>
      list.push({
        id: `action-${a.label}`,
        label: a.label,
        subtitle: `Action rapide (${a.category})`,
        group: 'Actions rapides',
        href: a.href,
        icon: <Plus className="h-4 w-4 text-brand" aria-hidden="true" />,
      }),
    );

    const matchedNav = navItems.filter(
      (i) =>
        !q ||
        i.label.toLowerCase().includes(q) ||
        i.categoryLabel.toLowerCase().includes(q) ||
        i.href.toLowerCase().includes(q),
    );
    matchedNav.slice(0, 14).forEach((i) =>
      list.push({
        id: `nav-${i.id}`,
        label: i.label,
        subtitle: i.categoryLabel,
        group: 'Navigation',
        href: i.href,
        icon: <EnterpriseIcon name={i.icon} className="h-4 w-4 text-muted" />,
      }),
    );

    return list;
  }, [liveSearchQuery.data, debounced, query, navItems, hasPermission]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, entries.length]);

  const selectEntry = (entry: PaletteEntry) => {
    dialogRef.current?.close();
    router.push(entry.href);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as any)}
      className="command-palette-dialog"
    >
      <h2 id={titleId} className="sr-only">
        Palette de commandes et recherche globale INNOV MAROC OS
      </h2>
      <div className="flex items-center gap-2.5 border-b border-edge px-4 py-3 bg-surface">
        <Search className="h-4 w-4 text-subtle shrink-0" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((prev) => Math.min(entries.length - 1, prev + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((prev) => Math.max(0, prev - 1));
            } else if (e.key === 'Enter' && entries[activeIndex]) {
              e.preventDefault();
              selectEntry(entries[activeIndex]);
            }
          }}
          placeholder="Tapez un client, une facture, une formation ou une commande..."
          aria-label="Recherche globale"
          className="flex-1 border-0 bg-transparent p-0 text-sm text-ink placeholder:text-subtle focus:shadow-none min-h-0"
        />
        <button
          type="button"
          aria-label="Fermer la recherche"
          onClick={() => dialogRef.current?.close()}
          className="inline-flex h-7 w-7 min-h-0 items-center justify-center rounded-control border border-edge text-muted hover:bg-canvas hover:text-ink"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="max-h-[60dvh] overflow-y-auto bg-surface p-2">
        {liveSearchQuery.isFetching && debounced.length >= 2 && (
          <p className="px-3 py-2 text-xs text-muted">
            Recherche en cours sur les modules CRM, Finance, Formation et Documents...
          </p>
        )}

        {entries.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-muted">
            Aucun resultat pour &laquo;{query}&raquo;. Essayez un nom de client, un code facture ou un module.
          </div>
        ) : (
          <ul className="space-y-0.5 m-0 p-0 list-none">
            {entries.map((entry, idx) => {
              const prevGroup = idx > 0 ? entries[idx - 1].group : null;
              const showGroup = entry.group !== prevGroup;
              const isSelected = idx === activeIndex;
              return (
                <React.Fragment key={entry.id}>
                  {showGroup && (
                    <li
                      aria-hidden="true"
                      className="px-2.5 pt-2.5 pb-1 text-[11px] font-semibold text-subtle"
                    >
                      {entry.group}
                    </li>
                  )}
                  <li>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectEntry(entry)}
                      className={`w-full flex items-center justify-between gap-3 rounded-control px-2.5 py-2 text-left text-[13px] transition-colors ${
                        isSelected
                          ? 'bg-brand-subtle text-brand-subtle-ink'
                          : 'text-ink hover:bg-canvas'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        {entry.icon}
                        <span className="min-w-0">
                          <span className="font-medium block truncate">{entry.label}</span>
                          {entry.subtitle && (
                            <span className="text-[11.5px] text-muted block truncate">
                              {entry.subtitle}
                            </span>
                          )}
                        </span>
                      </span>
                      <ArrowRight
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isSelected ? 'text-brand opacity-100' : 'opacity-0'
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                </React.Fragment>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-t border-edge bg-canvas px-4 py-2 flex items-center justify-between text-[11px] text-muted">
        <div className="flex items-center gap-3">
          <span>
            <kbd className="rounded border border-edge bg-surface px-1 py-0.5 font-mono text-[10px]">
              ↑↓
            </kbd>{' '}
            Naviguer
          </span>
          <span>
            <kbd className="rounded border border-edge bg-surface px-1 py-0.5 font-mono text-[10px]">
              ↵
            </kbd>{' '}
            Ouvrir
          </span>
          <span>
            <kbd className="rounded border border-edge bg-surface px-1 py-0.5 font-mono text-[10px]">
              Esc
            </kbd>{' '}
            Fermer
          </span>
        </div>
        <span className="hidden sm:inline">INNOV MAROC Command Palette</span>
      </div>
    </dialog>
  );
}
