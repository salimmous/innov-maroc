'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import {
  DataStateView,
  EnterpriseDataTable,
  FilterBar,
  KPIWidget,
  ModalDialog,
  PageHeader,
  PaginationBar,
  SearchInput,
  StatusBadge,
  StatusTag,
  UserAvatar,
  formatMad,
} from '@/components/ui';

type CrmTab =
  | 'leads'
  | 'customers'
  | 'contacts'
  | 'companies'
  | 'opportunities'
  | 'pipelines';

const VALID_TABS: CrmTab[] = [
  'leads',
  'customers',
  'contacts',
  'companies',
  'opportunities',
  'pipelines',
];

export default function CrmEnterprisePage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const paramTab = searchParams.get('tab') as CrmTab | null;
  const [tab, setTab] = useState<CrmTab>(
    paramTab && VALID_TABS.includes(paramTab) ? paramTab : 'customers',
  );

  useEffect(() => {
    if (paramTab && VALID_TABS.includes(paramTab) && paramTab !== tab) {
      setTab(paramTab);
    }
  }, [paramTab, tab]);

  const switchTab = (next: CrmTab) => {
    setTab(next);
    router.replace(`/crm?tab=${next}`, { scroll: false });
  };

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [createLeadOpen, setCreateLeadOpen] = useState(false);
  const [createCompanyOpen, setCreateCompanyOpen] = useState(false);
  const [createContactOpen, setCreateContactOpen] = useState(false);
  const [createOppOpen, setCreateOppOpen] = useState(false);
  const [importCsvOpen, setImportCsvOpen] = useState(false);
  const [mergeDialogLeadId, setMergeDialogLeadId] = useState<string | null>(null);
  const [secondaryMergeId, setSecondaryMergeId] = useState('');
  const [csvText, setCsvText] = useState('fullName,email,phone,company,city\n');

  const [leadForm, setLeadForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    companyName: '',
    position: '',
    city: 'Casablanca',
    sourceCode: 'MANUAL',
    interestedCategoryId: '',
    requestedFormat: 'IN_COMPANY',
    participantCount: 6,
    csfInterest: true,
    estimatedValueMad: '',
    summaryNotes: '',
  });

  const [companyForm, setCompanyForm] = useState({
    name: '',
    ice: '',
    rc: '',
    city: 'Casablanca',
    phone: '',
    email: '',
    csfEligible: true,
  });

  const [contactForm, setContactForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    position: '',
    city: 'Casablanca',
    marketingConsent: true,
  });

  const [oppForm, setOppForm] = useState({
    title: '',
    customerId: '',
    amountMad: '24000',
    probability: '60',
    expectedCloseDate: '',
    csfDossier: true,
  });

  const taxonomyQuery = useQuery({
    queryKey: ['training-taxonomy'],
    queryFn: () => apiFetch<any[]>('/training/taxonomy'),
  });

  const leadsQuery = useQuery({
    queryKey: ['crm-leads', search, statusFilter, priorityFilter, page, pageSize],
    queryFn: () => {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (search) qs.set('search', search);
      if (statusFilter) qs.set('status', statusFilter);
      if (priorityFilter) qs.set('priority', priorityFilter);
      return apiFetch<any[]>(`/crm/leads?${qs.toString()}`);
    },
    enabled: tab === 'leads',
  });

  const customersQuery = useQuery({
    queryKey: ['crm-customers', search, page, pageSize],
    queryFn: () => {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (search) qs.set('search', search);
      return apiFetch<any[]>(`/crm/customers?${qs.toString()}`);
    },
    enabled: tab === 'customers' || createOppOpen,
  });

  const contactsQuery = useQuery({
    queryKey: ['crm-contacts', search, page, pageSize],
    queryFn: () => {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (search) qs.set('search', search);
      return apiFetch<any[]>(`/crm/contacts?${qs.toString()}`);
    },
    enabled: tab === 'contacts',
  });

  const companiesQuery = useQuery({
    queryKey: ['crm-companies', search, page, pageSize],
    queryFn: () => {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (search) qs.set('search', search);
      return apiFetch<any[]>(`/crm/companies?${qs.toString()}`);
    },
    enabled: tab === 'companies',
  });

  const opportunitiesQuery = useQuery({
    queryKey: ['crm-opportunities', page, pageSize],
    queryFn: () =>
      apiFetch<any[]>(`/crm/opportunities?page=${page}&pageSize=${pageSize}`),
    enabled: tab === 'opportunities',
  });

  const pipelinesQuery = useQuery({
    queryKey: ['crm-pipelines'],
    queryFn: () => apiFetch<any[]>('/crm/pipelines'),
    enabled: tab === 'pipelines',
  });

  const createLeadMutation = useMutation({
    mutationFn: () =>
      apiFetch('/crm/leads', {
        method: 'POST',
        body: JSON.stringify({
          ...leadForm,
          participantCount: Number(leadForm.participantCount) || undefined,
          estimatedValueMad: leadForm.estimatedValueMad
            ? Number(leadForm.estimatedValueMad)
            : undefined,
          interestedCategoryId: leadForm.interestedCategoryId || undefined,
        }),
      }),
    onSuccess: (res) => {
      setCreateLeadOpen(false);
      setFeedback(
        `Prospect ${res.data.lead.reference} enregistre (doublons detectes: ${res.data.duplicatesDetected}).`,
      );
      queryClient.invalidateQueries({ queryKey: ['crm-leads'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const convertLeadMutation = useMutation({
    mutationFn: (leadId: string) =>
      apiFetch(`/crm/leads/${leadId}/convert`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: (res) => {
      setFeedback(
        `Converti en client ${res.data.customer.customerCode} et opportunite ${res.data.opportunity.reference}.`,
      );
      queryClient.invalidateQueries({ queryKey: ['crm-leads'] });
      queryClient.invalidateQueries({ queryKey: ['crm-customers'] });
      queryClient.invalidateQueries({ queryKey: ['crm-opportunities'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const bulkStatusMutation = useMutation({
    mutationFn: (status: string) =>
      apiFetch('/crm/leads/bulk', {
        method: 'POST',
        body: JSON.stringify({ leadIds: selectedLeadIds, status }),
      }),
    onSuccess: (res) => {
      setFeedback(`${res.data.updatedCount} prospect(s) mis a jour en masse.`);
      setSelectedLeadIds([]);
      queryClient.invalidateQueries({ queryKey: ['crm-leads'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const mergeMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/crm/leads/${mergeDialogLeadId}/merge`, {
        method: 'POST',
        body: JSON.stringify({ secondaryLeadId: secondaryMergeId }),
      }),
    onSuccess: () => {
      setMergeDialogLeadId(null);
      setSecondaryMergeId('');
      setFeedback('Fusion des prospects effectuee avec conservation integrale de l historique.');
      queryClient.invalidateQueries({ queryKey: ['crm-leads'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const importCsvMutation = useMutation({
    mutationFn: () =>
      apiFetch('/crm/leads/import-csv', {
        method: 'POST',
        body: JSON.stringify({ csv: csvText }),
      }),
    onSuccess: (res) => {
      setImportCsvOpen(false);
      setFeedback(
        `Import CSV termine: ${res.data.imported} importe(s), ${res.data.duplicates} doublon(s) signale(s).`,
      );
      queryClient.invalidateQueries({ queryKey: ['crm-leads'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const createCompanyMutation = useMutation({
    mutationFn: () =>
      apiFetch('/crm/companies', {
        method: 'POST',
        body: JSON.stringify(companyForm),
      }),
    onSuccess: () => {
      setCreateCompanyOpen(false);
      setFeedback('Entreprise et profil client B2B crees.');
      queryClient.invalidateQueries({ queryKey: ['crm-companies'] });
      queryClient.invalidateQueries({ queryKey: ['crm-customers'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const createContactMutation = useMutation({
    mutationFn: () =>
      apiFetch('/crm/contacts', {
        method: 'POST',
        body: JSON.stringify(contactForm),
      }),
    onSuccess: () => {
      setCreateContactOpen(false);
      setFeedback('Contact professionnel cree dans l annuaire CRM.');
      queryClient.invalidateQueries({ queryKey: ['crm-contacts'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const createOppMutation = useMutation({
    mutationFn: () =>
      apiFetch('/crm/opportunities', {
        method: 'POST',
        body: JSON.stringify({
          title: oppForm.title,
          customerId: oppForm.customerId,
          amountMad: Number(oppForm.amountMad),
          probability: Number(oppForm.probability),
          expectedCloseDate: oppForm.expectedCloseDate || undefined,
          csfDossier: oppForm.csfDossier,
        }),
      }),
    onSuccess: (res) => {
      setCreateOppOpen(false);
      setFeedback(`Opportunite ${res.data.reference} ouverte.`);
      queryClient.invalidateQueries({ queryKey: ['crm-opportunities'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const handleExportCsv = async () => {
    try {
      const res = await apiFetch<{ filename: string; csv: string }>('/crm/leads/export-csv');
      const blob = new Blob([res.data.csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.data.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback(`Erreur export CSV: ${(err as Error).message}`);
    }
  };

  const allCategories = (taxonomyQuery.data?.data || []).flatMap((p: any) =>
    p.categories.map((c: any) => ({ id: c.id, label: `${p.name} / ${c.name}` })),
  );

  const tabDefs: Array<{ id: CrmTab; label: string }> = [
    { id: 'customers', label: 'Customers (360)' },
    { id: 'leads', label: 'Leads' },
    { id: 'contacts', label: 'Contacts' },
    { id: 'companies', label: 'Companies' },
    { id: 'opportunities', label: 'Sales Pipeline' },
    { id: 'pipelines', label: 'Pipelines & Stages' },
  ];

  const totalCustomersCount =
    customersQuery.data?.meta?.total ?? (customersQuery.data?.data || []).length;
  const leadsRows: any[] = leadsQuery.data?.data || [];
  const totalLeadsCount = leadsQuery.data?.meta?.total ?? leadsRows.length;
  const newThisMonthCount = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return (customersQuery.data?.data || []).filter(
      (c: any) => c.createdAt && new Date(c.createdAt).getTime() >= monthStart,
    ).length;
  }, [customersQuery.data]);
  const atRiskCount = useMemo(
    () =>
      leadsRows.filter(
        (l: any) => l.priority === 'CRITICAL' || l.status === 'NEW',
      ).length,
    [leadsRows],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        description="Gerez l ensemble de vos relations clients, entreprises B2B, contacts, prospects et opportunites commerciales."
        actions={
          <>
            <button
              type="button"
              onClick={() => setImportCsvOpen(true)}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors"
            >
              Importer
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors"
            >
              Exporter
            </button>
            <button
              type="button"
              onClick={() => setCreateCompanyOpen(true)}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors"
            >
              + Entreprise
            </button>
            <button
              type="button"
              onClick={() => setCreateContactOpen(true)}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors"
            >
              + Contact
            </button>
            <button
              type="button"
              onClick={() => setCreateOppOpen(true)}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors"
            >
              + Opportunite
            </button>
            <button
              type="button"
              onClick={() => setCreateLeadOpen(true)}
              className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
            >
              + Add Customer / Lead
            </button>
          </>
        }
      />

      {/* Section 7: CRM KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KPIWidget
          label="Total Customers"
          value={totalCustomersCount}
          subtext="Comptes unifies 360"
          onAction={() => switchTab('customers')}
          actionLabel="Afficher"
        />
        <KPIWidget
          label="New This Month"
          value={newThisMonthCount}
          subtext="Nouveaux comptes ce mois"
          tone="success"
        />
        <KPIWidget
          label="Active Leads"
          value={totalLeadsCount}
          subtext="Prospects en qualification"
          onAction={() => switchTab('leads')}
          actionLabel="Qualifier"
        />
        <KPIWidget
          label="Customers & Leads at Risk"
          value={atRiskCount}
          subtext="Priorite critique ou SLA a traiter"
          tone={atRiskCount > 0 ? 'warning' : 'success'}
          onAction={() => {
            switchTab('leads');
            setPriorityFilter('CRITICAL');
          }}
          actionLabel="Examiner"
        />
      </div>

      {feedback && (
        <div
          role="status"
          className="rounded-panel border border-status-ok-edge bg-status-ok-bg px-4 py-2.5 flex justify-between items-center text-xs text-status-ok-ink"
        >
          <span className="font-medium">{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline min-h-0 py-0.5"
          >
            Fermer
          </button>
        </div>
      )}

      <div className="enterprise-tablist" role="tablist" aria-label="Sections CRM">
        {tabDefs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              switchTab(t.id);
              setPage(1);
            }}
            className="enterprise-tab"
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab !== 'pipelines' && tab !== 'opportunities' && (
        <FilterBar
          activeCount={
            (search ? 1 : 0) + (statusFilter ? 1 : 0) + (priorityFilter ? 1 : 0)
          }
          onReset={() => {
            setSearch('');
            setStatusFilter('');
            setPriorityFilter('');
            setPage(1);
          }}
          rightSlot={
            tab === 'leads' ? (
              <div className="flex flex-wrap items-center gap-1 text-[11.5px]">
                <span className="text-muted pr-1">Vues :</span>
                {[
                  { label: 'Tous', st: '', pr: '' },
                  { label: 'Nouveaux', st: 'NEW', pr: '' },
                  { label: 'Qualifies', st: 'QUALIFIED', pr: '' },
                  { label: 'Critiques', st: '', pr: 'CRITICAL' },
                ].map((view) => (
                  <button
                    key={view.label}
                    type="button"
                    onClick={() => {
                      setStatusFilter(view.st);
                      setPriorityFilter(view.pr);
                      setPage(1);
                    }}
                    className={`rounded-tag px-2 py-1 min-h-0 font-medium transition-colors ${
                      statusFilter === view.st && priorityFilter === view.pr
                        ? 'bg-brand-subtle text-brand-subtle-ink'
                        : 'bg-canvas text-muted hover:text-ink'
                    }`}
                  >
                    {view.label}
                  </button>
                ))}
              </div>
            ) : undefined
          }
        >
          <SearchInput
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            placeholder="Rechercher par nom, societe, email, telephone, ICE..."
            className="flex-1 min-w-[220px]"
          />
          {tab === 'leads' && (
            <>
              <select
                aria-label="Filtrer par statut"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-control border border-control bg-surface px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="">Tous les statuts</option>
                <option value="NEW">NEW</option>
                <option value="CLASSIFIED">CLASSIFIED</option>
                <option value="CONTACTED">CONTACTED</option>
                <option value="QUALIFIED">QUALIFIED</option>
                <option value="PROPOSAL_SENT">PROPOSAL_SENT</option>
                <option value="NEGOTIATION">NEGOTIATION</option>
                <option value="WON">WON</option>
                <option value="LOST">LOST</option>
              </select>
              <select
                aria-label="Filtrer par priorite"
                value={priorityFilter}
                onChange={(e) => {
                  setPriorityFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-control border border-control bg-surface px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="">Toutes priorites</option>
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
            </>
          )}
        </FilterBar>
      )}

      {/* LEADS TAB */}
      {tab === 'leads' && (
        <DataStateView
          loading={leadsQuery.isLoading}
          error={leadsQuery.error as Error | null}
          empty={(leadsQuery.data?.data || []).length === 0}
          emptyTitle="Aucun prospect sur ce filtre"
          emptyDescription="Creez un prospect manuellement, importez un CSV ou connectez le formulaire innov-maroc.com."
          emptyActionLabel="+ Creer un Lead"
          onEmptyAction={() => setCreateLeadOpen(true)}
          onRetry={() => leadsQuery.refetch()}
        >
          <EnterpriseDataTable
            caption="Liste des prospects CRM"
            rows={leadsQuery.data?.data || []}
            selectable
            selectedIds={selectedLeadIds}
            onSelectionChange={setSelectedLeadIds}
            bulkActions={
              <>
                <button
                  type="button"
                  onClick={() => bulkStatusMutation.mutate('CONTACTED')}
                  className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink"
                >
                  Marquer CONTACTED
                </button>
                <button
                  type="button"
                  onClick={() => bulkStatusMutation.mutate('QUALIFIED')}
                  className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink"
                >
                  Marquer QUALIFIED
                </button>
              </>
            }
            columns={[
              {
                key: 'reference',
                header: 'Reference',
                sortable: true,
                render: (lead: any) => (
                  <div className="font-mono text-xs font-semibold text-ink">
                    {lead.reference}
                    {lead.duplicateOfId && (
                      <div className="mt-0.5">
                        <StatusTag tone="warn" label="Doublon" />
                      </div>
                    )}
                  </div>
                ),
              },
              {
                key: 'fullName',
                header: 'Prospect & Entreprise',
                sortable: true,
                render: (lead: any) => (
                  <div className="text-xs">
                    <div className="font-semibold text-ink">{lead.fullName}</div>
                    <div className="text-muted">
                      {lead.companyName || 'Individuel'} | {lead.email || lead.phone || '-'}
                    </div>
                  </div>
                ),
              },
              {
                key: 'category',
                header: 'Categorie / Besoin',
                sortable: true,
                getSortValue: (l: any) => l.interestedCategory?.name || '',
                render: (lead: any) => (
                  <div className="text-xs text-ink">
                    {lead.interestedCategory?.name || 'A qualifier'}
                    {lead.csfInterest && (
                      <span className="ml-1.5 font-mono text-[11px] text-brand">[CSF]</span>
                    )}
                  </div>
                ),
              },
              {
                key: 'estimatedValueMad',
                header: 'Valeur Estimee',
                sortable: true,
                sortType: 'number',
                getSortValue: (l: any) => Number(l.estimatedValueMad || 0),
                render: (lead: any) => (
                  <span className="font-mono text-xs text-ink">
                    {formatMad(lead.estimatedValueMad)}
                  </span>
                ),
              },
              {
                key: 'score',
                header: 'Score & Priorite',
                sortable: true,
                sortType: 'number',
                render: (lead: any) => (
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs font-semibold">{lead.score}/100</span>
                    <StatusTag
                      tone={
                        lead.priority === 'CRITICAL' || lead.priority === 'HIGH'
                          ? 'err'
                          : lead.priority === 'MEDIUM'
                            ? 'warn'
                            : 'neutral'
                      }
                      label={lead.priority}
                    />
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Statut',
                sortable: true,
                render: (lead: any) => (
                  <StatusTag tone={lead.status === 'WON' ? 'ok' : 'brand'} label={lead.status} />
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                hideable: false,
                render: (lead: any) => (
                  <div className="flex flex-wrap gap-1.5">
                    {lead.status !== 'WON' && (
                      <button
                        type="button"
                        onClick={() => convertLeadMutation.mutate(lead.id)}
                        className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                      >
                        Convertir Client
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMergeDialogLeadId(lead.id)}
                      className="rounded-control border border-control bg-surface px-2 py-1 text-xs font-medium text-ink hover:bg-elevated"
                    >
                      Fusionner
                    </button>
                    {lead.customer?.id && (
                      <Link
                        href={`/crm/customers/${lead.customer.id}`}
                        className="rounded-control border border-edge bg-canvas px-2 py-1 text-xs font-semibold text-brand hover:underline"
                      >
                        Vue 360
                      </Link>
                    )}
                  </div>
                ),
              },
            ]}
          />
          <PaginationBar
            meta={leadsQuery.data?.meta}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        </DataStateView>
      )}

      {/* CUSTOMERS 360 TAB */}
      {tab === 'customers' && (
        <DataStateView
          loading={customersQuery.isLoading}
          error={customersQuery.error as Error | null}
          empty={(customersQuery.data?.data || []).length === 0}
          emptyTitle="Aucun compte client actif"
          emptyDescription="Convertissez un prospect qualifie ou creez une entreprise B2B pour ouvrir un dossier client 360."
          emptyActionLabel="+ Nouvelle Entreprise Cliente"
          onEmptyAction={() => setCreateCompanyOpen(true)}
        >
          <EnterpriseDataTable
            caption="Comptes clients unifies 360"
            rows={customersQuery.data?.data || []}
            columns={[
              {
                key: 'displayName',
                header: 'Customer',
                sortable: true,
                render: (c: any) => (
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar name={c.displayName || 'Client'} size="xs" />
                    <div className="min-w-0">
                      <Link
                        href={`/crm/customers/${c.id}`}
                        className="font-semibold text-ink hover:text-brand hover:underline truncate block"
                      >
                        {c.displayName}
                      </Link>
                      <span className="font-mono text-[11px] text-subtle">
                        {c.customerCode}
                      </span>
                    </div>
                  </div>
                ),
              },
              {
                key: 'company',
                header: 'Company',
                sortable: true,
                getSortValue: (c: any) => c.company?.name || c.displayName || '',
                render: (c: any) => (
                  <div className="text-xs">
                    <div className="font-medium text-ink">
                      {c.company?.name || c.customerType || 'Individuel'}
                    </div>
                    {c.ice && (
                      <div className="font-mono text-[11px] text-subtle">
                        ICE: {c.ice}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                key: 'billingEmail',
                header: 'Email & Phone',
                render: (c: any) => (
                  <div className="text-xs">
                    <div className="text-ink">{c.billingEmail || '-'}</div>
                    <div className="text-muted tabular-nums">
                      {c.billingPhone || '-'}
                    </div>
                  </div>
                ),
              },
              {
                key: 'originSource',
                header: 'Source',
                sortable: true,
                render: (c: any) => (
                  <span className="text-xs text-muted">{c.originSource || 'CRM'}</span>
                ),
              },
              {
                key: 'accountManager',
                header: 'Owner',
                render: (c: any) => (
                  <span className="text-xs text-muted">
                    {c.accountManager
                      ? `${c.accountManager.firstName} ${c.accountManager.lastName}`
                      : 'Equipe Commerciale'}
                  </span>
                ),
              },
              {
                key: 'lifecycleStage',
                header: 'Status',
                sortable: true,
                render: (c: any) => (
                  <StatusBadge
                    tone={
                      c.lifecycleStage === 'ACTIVE' || c.lifecycleStage === 'VIP'
                        ? 'success'
                        : 'brand'
                    }
                    label={c.lifecycleStage || 'ACTIVE'}
                  />
                ),
              },
              {
                key: 'activity',
                header: 'Activity',
                sortable: true,
                sortType: 'number',
                getSortValue: (c: any) =>
                  (c._count?.invoices ?? 0) + (c._count?.registrations ?? 0),
                render: (c: any) => (
                  <span className="text-xs text-muted tabular-nums">
                    {c._count?.quotations ?? 0} devis - {c._count?.invoices ?? 0} fact. -{' '}
                    {c._count?.registrations ?? 0} form.
                  </span>
                ),
              },
              {
                key: 'action',
                header: 'Profil',
                hideable: false,
                render: (c: any) => (
                  <Link
                    href={`/crm/customers/${c.id}`}
                    className="rounded-control border border-control bg-surface hover:bg-canvas px-2.5 py-1 min-h-0 text-xs font-medium text-ink"
                  >
                    Ouvrir 360
                  </Link>
                ),
              },
            ]}
          />
          <PaginationBar
            meta={customersQuery.data?.meta}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        </DataStateView>
      )}

      {/* CONTACTS TAB */}
      {tab === 'contacts' && (
        <DataStateView
          loading={contactsQuery.isLoading}
          error={contactsQuery.error as Error | null}
          empty={(contactsQuery.data?.data || []).length === 0}
          emptyTitle="Aucun contact individuel"
          emptyDescription="Ajoutez un interlocuteur DRH, Responsable Formation ou Acheteur B2B."
          emptyActionLabel="+ Ajouter un Contact"
          onEmptyAction={() => setCreateContactOpen(true)}
        >
          <EnterpriseDataTable
            caption="Repertoire des contacts"
            rows={contactsQuery.data?.data || []}
            columns={[
              {
                key: 'fullName',
                header: 'Nom complet',
                sortable: true,
                render: (ct: any) => (
                  <div className="text-xs">
                    <div className="font-semibold text-ink">{ct.fullName}</div>
                    <div className="text-muted">{ct.position || 'Interlocuteur'}</div>
                  </div>
                ),
              },
              {
                key: 'email',
                header: 'Email',
                sortable: true,
                render: (ct: any) => <span className="text-xs text-ink">{ct.email || '-'}</span>,
              },
              {
                key: 'phone',
                header: 'Telephone / WhatsApp',
                render: (ct: any) => (
                  <span className="font-mono text-xs text-muted">
                    {ct.phone || ct.whatsappPhone || '-'}
                  </span>
                ),
              },
              {
                key: 'company',
                header: 'Entreprise',
                sortable: true,
                getSortValue: (ct: any) => ct.company?.name || '',
                render: (ct: any) => (
                  <span className="text-xs text-ink">{ct.company?.name || 'Individuel'}</span>
                ),
              },
              {
                key: 'consent',
                header: 'Consentement Loi 09-08',
                render: (ct: any) => (
                  <StatusTag
                    tone={ct.marketingConsent ? 'ok' : 'neutral'}
                    label={ct.marketingConsent ? 'Opt-in actif' : 'Transactionnel seul'}
                  />
                ),
              },
            ]}
          />
          <PaginationBar
            meta={contactsQuery.data?.meta}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        </DataStateView>
      )}

      {/* COMPANIES TAB */}
      {tab === 'companies' && (
        <DataStateView
          loading={companiesQuery.isLoading}
          error={companiesQuery.error as Error | null}
          empty={(companiesQuery.data?.data || []).length === 0}
          emptyTitle="Aucune entreprise enregistree"
          emptyDescription="Creez une fiche entreprise avec ICE et eligibilite CSF/OFPPT."
          emptyActionLabel="+ Nouvelle Entreprise"
          onEmptyAction={() => setCreateCompanyOpen(true)}
        >
          <EnterpriseDataTable
            caption="Entreprises B2B"
            rows={companiesQuery.data?.data || []}
            columns={[
              {
                key: 'name',
                header: 'Raison Sociale',
                sortable: true,
                render: (co: any) => (
                  <span className="text-xs font-semibold text-ink">{co.name}</span>
                ),
              },
              {
                key: 'city',
                header: 'Ville / Pays',
                sortable: true,
                render: (co: any) => (
                  <span className="text-xs text-muted">
                    {co.city || '-'}, {co.country}
                  </span>
                ),
              },
              {
                key: 'ice',
                header: 'ICE',
                sortable: true,
                render: (co: any) => (
                  <span className="font-mono text-xs text-ink">{co.ice || '-'}</span>
                ),
              },
              {
                key: 'csfEligible',
                header: 'Statut CSF / OFPPT',
                render: (co: any) => (
                  <StatusTag
                    tone={co.csfEligible ? 'ok' : 'neutral'}
                    label={co.csfEligible ? 'Eligible CSF' : 'Hors CSF'}
                  />
                ),
              },
              {
                key: 'volume',
                header: 'Contacts & Leads',
                render: (co: any) => (
                  <span className="font-mono text-xs text-muted">
                    {co._count?.contacts ?? 0} contacts | {co._count?.leads ?? 0} leads
                  </span>
                ),
              },
              {
                key: 'profile',
                header: 'Compte Client',
                hideable: false,
                render: (co: any) =>
                  co.customer?.id ? (
                    <Link
                      href={`/crm/customers/${co.customer.id}`}
                      className="text-xs font-semibold text-brand hover:underline"
                    >
                      Fiche 360 ({co.customer.customerCode})
                    </Link>
                  ) : (
                    <span className="text-xs text-muted">-</span>
                  ),
              },
            ]}
          />
          <PaginationBar
            meta={companiesQuery.data?.meta}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        </DataStateView>
      )}

      {/* OPPORTUNITIES TAB */}
      {tab === 'opportunities' && (
        <DataStateView
          loading={opportunitiesQuery.isLoading}
          error={opportunitiesQuery.error as Error | null}
          empty={(opportunitiesQuery.data?.data || []).length === 0}
          emptyTitle="Aucune opportunite commerciale en cours"
          emptyDescription="Ouvrez une opportunite chiffree sur un compte client ou convertissez un prospect qualifie."
          emptyActionLabel="+ Nouvelle Opportunite"
          onEmptyAction={() => setCreateOppOpen(true)}
        >
          <EnterpriseDataTable
            caption="Portefeuille des opportunites commerciales"
            rows={opportunitiesQuery.data?.data || []}
            columns={[
              {
                key: 'reference',
                header: 'Reference',
                sortable: true,
                render: (op: any) => (
                  <span className="font-mono text-xs font-semibold text-ink">
                    {op.reference}
                  </span>
                ),
              },
              {
                key: 'title',
                header: 'Affaire & Compte Client',
                sortable: true,
                render: (op: any) => (
                  <div className="text-xs">
                    <div className="font-semibold text-ink">{op.title}</div>
                    {op.customer && (
                      <Link
                        href={`/crm/customers/${op.customer.id}`}
                        className="text-brand hover:underline"
                      >
                        {op.customer.displayName} ({op.customer.customerCode})
                      </Link>
                    )}
                  </div>
                ),
              },
              {
                key: 'stage',
                header: 'Etape Pipeline',
                sortable: true,
                getSortValue: (op: any) => op.stage?.name || '',
                render: (op: any) => (
                  <StatusTag tone="brand" label={op.stage?.name || 'Qualification'} />
                ),
              },
              {
                key: 'amountMad',
                header: 'Montant Estime',
                sortable: true,
                sortType: 'number',
                getSortValue: (op: any) => Number(op.amountMad || 0),
                render: (op: any) => (
                  <span className="font-mono text-xs font-semibold text-ink">
                    {formatMad(op.amountMad)}
                  </span>
                ),
              },
              {
                key: 'probability',
                header: 'Probabilite',
                sortable: true,
                sortType: 'number',
                render: (op: any) => (
                  <StatusTag
                    tone={op.probability >= 60 ? 'ok' : 'warn'}
                    label={`${op.probability}%`}
                  />
                ),
              },
              {
                key: 'owner',
                header: 'Responsable',
                render: (op: any) => (
                  <span className="text-xs text-muted">
                    {op.owner ? `${op.owner.firstName} ${op.owner.lastName}` : 'Direction'}
                  </span>
                ),
              },
            ]}
          />
          <PaginationBar
            meta={opportunitiesQuery.data?.meta}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        </DataStateView>
      )}

      {/* PIPELINES TAB */}
      {tab === 'pipelines' && (
        <DataStateView
          loading={pipelinesQuery.isLoading}
          error={pipelinesQuery.error as Error | null}
          empty={(pipelinesQuery.data?.data || []).length === 0}
        >
          <div className="space-y-4">
            {(pipelinesQuery.data?.data || []).map((pipe: any) => (
              <div
                key={pipe.id}
                className="rounded-panel border border-edge bg-surface p-5 space-y-4"
              >
                <div>
                  <h2 className="text-base font-semibold text-ink">{pipe.name}</h2>
                  <p className="text-xs text-muted">{pipe.description}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
                  {pipe.stages.map((st: any) => (
                    <div
                      key={st.id}
                      className="rounded-control border border-edge bg-canvas p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-ink">
                          {st.sortOrder}. {st.name}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-brand">
                          {st.winProbability}%
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-muted">
                        {st._count?.leads ?? 0} leads | {st._count?.opportunities ?? 0} opp.
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </DataStateView>
      )}

      {/* MODALS */}
      <ModalDialog
        open={createLeadOpen}
        onClose={() => setCreateLeadOpen(false)}
        title="Nouveau Prospect (Lead CRM)"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createLeadMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="lead-name" className="text-xs font-medium text-ink">
                Nom complet <span aria-hidden="true">*</span>
              </label>
              <input
                id="lead-name"
                required
                value={leadForm.fullName}
                onChange={(e) => setLeadForm({ ...leadForm, fullName: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="lead-company" className="text-xs font-medium text-ink">
                Societe / Organisme
              </label>
              <input
                id="lead-company"
                value={leadForm.companyName}
                onChange={(e) => setLeadForm({ ...leadForm, companyName: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="lead-email" className="text-xs font-medium text-ink">
                Email professionnel
              </label>
              <input
                id="lead-email"
                type="email"
                value={leadForm.email}
                onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="lead-phone" className="text-xs font-medium text-ink">
                Telephone / WhatsApp
              </label>
              <input
                id="lead-phone"
                type="tel"
                value={leadForm.phone}
                onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="lead-cat" className="text-xs font-medium text-ink">
                Categorie de formation INNOV MAROC
              </label>
              <select
                id="lead-cat"
                value={leadForm.interestedCategoryId}
                onChange={(e) =>
                  setLeadForm({ ...leadForm, interestedCategoryId: e.target.value })
                }
                className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
              >
                <option value="">Selectionner parmi les 46 categories...</option>
                {allCategories.map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="lead-val" className="text-xs font-medium text-ink">
                Valeur estimee (MAD HT)
              </label>
              <input
                id="lead-val"
                type="number"
                min={0}
                value={leadForm.estimatedValueMad}
                onChange={(e) =>
                  setLeadForm({ ...leadForm, estimatedValueMad: e.target.value })
                }
                className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-sm text-ink"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-ink">
            <input
              type="checkbox"
              checked={leadForm.csfInterest}
              onChange={(e) => setLeadForm({ ...leadForm, csfInterest: e.target.checked })}
            />
            Accompagnement remboursement CSF / OFPPT souhaite
          </label>

          <div className="flex flex-col gap-1">
            <label htmlFor="lead-notes" className="text-xs font-medium text-ink">
              Notes de qualification
            </label>
            <textarea
              id="lead-notes"
              rows={2}
              value={leadForm.summaryNotes}
              onChange={(e) => setLeadForm({ ...leadForm, summaryNotes: e.target.value })}
              className="rounded-control border border-control bg-surface p-2.5 text-sm text-ink"
            />
          </div>

          <button
            type="submit"
            disabled={createLeadMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Enregistrer et Qualifier le Lead
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={createCompanyOpen}
        onClose={() => setCreateCompanyOpen(false)}
        title="Nouvelle Entreprise & Compte Client B2B"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createCompanyMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="co-name" className="text-xs font-medium text-ink">
              Raison sociale <span aria-hidden="true">*</span>
            </label>
            <input
              id="co-name"
              required
              value={companyForm.name}
              onChange={(e) => setCompanyForm({ ...companyForm, name: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="co-ice" className="text-xs font-medium text-ink">
                ICE (15 chiffres Maroc)
              </label>
              <input
                id="co-ice"
                value={companyForm.ice}
                onChange={(e) => setCompanyForm({ ...companyForm, ice: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="co-city" className="text-xs font-medium text-ink">
                Ville
              </label>
              <input
                id="co-city"
                value={companyForm.city}
                onChange={(e) => setCompanyForm({ ...companyForm, city: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="co-em" className="text-xs font-medium text-ink">
                Email facturation
              </label>
              <input
                id="co-em"
                type="email"
                value={companyForm.email}
                onChange={(e) => setCompanyForm({ ...companyForm, email: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="co-ph" className="text-xs font-medium text-ink">
                Standard telephonique
              </label>
              <input
                id="co-ph"
                value={companyForm.phone}
                onChange={(e) => setCompanyForm({ ...companyForm, phone: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={createCompanyMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Creer l Entreprise et Ouvrir le Compte Client
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={createContactOpen}
        onClose={() => setCreateContactOpen(false)}
        title="Nouveau Contact Professionnel"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createContactMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="ct-fn" className="text-xs font-medium text-ink">
                Prenom <span aria-hidden="true">*</span>
              </label>
              <input
                id="ct-fn"
                required
                value={contactForm.firstName}
                onChange={(e) => setContactForm({ ...contactForm, firstName: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="ct-ln" className="text-xs font-medium text-ink">
                Nom <span aria-hidden="true">*</span>
              </label>
              <input
                id="ct-ln"
                required
                value={contactForm.lastName}
                onChange={(e) => setContactForm({ ...contactForm, lastName: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="ct-em" className="text-xs font-medium text-ink">
                Email
              </label>
              <input
                id="ct-em"
                type="email"
                value={contactForm.email}
                onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="ct-ph" className="text-xs font-medium text-ink">
                Telephone
              </label>
              <input
                id="ct-ph"
                value={contactForm.phone}
                onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={contactForm.marketingConsent}
              onChange={(e) =>
                setContactForm({ ...contactForm, marketingConsent: e.target.checked })
              }
            />
            Consentement explicite opt-in Loi 09-08 (campagnes emailing)
          </label>
          <button
            type="submit"
            disabled={createContactMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Enregistrer le Contact
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={createOppOpen}
        onClose={() => setCreateOppOpen(false)}
        title="Ouvrir une Opportunite Commerciale"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createOppMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="op-cust" className="text-xs font-medium text-ink">
              Compte Client <span aria-hidden="true">*</span>
            </label>
            <select
              id="op-cust"
              required
              value={oppForm.customerId}
              onChange={(e) => setOppForm({ ...oppForm, customerId: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="">Selectionner un client...</option>
              {(customersQuery.data?.data || []).map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.customerCode} - {c.displayName}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="op-title" className="text-xs font-medium text-ink">
              Intitule de l opportunite <span aria-hidden="true">*</span>
            </label>
            <input
              id="op-title"
              required
              value={oppForm.title}
              onChange={(e) => setOppForm({ ...oppForm, title: e.target.value })}
              placeholder="Ex: Plan de formation Intra QHSE 2026"
              className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="op-amt" className="text-xs font-medium text-ink">
                Montant estime (MAD)
              </label>
              <input
                id="op-amt"
                type="number"
                min={0}
                value={oppForm.amountMad}
                onChange={(e) => setOppForm({ ...oppForm, amountMad: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-sm text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="op-prob" className="text-xs font-medium text-ink">
                Probabilite (%)
              </label>
              <input
                id="op-prob"
                type="number"
                min={0}
                max={100}
                value={oppForm.probability}
                onChange={(e) => setOppForm({ ...oppForm, probability: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-sm text-ink"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={createOppMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Creer l Opportunite
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={importCsvOpen}
        onClose={() => setImportCsvOpen(false)}
        title="Importer des Prospects par CSV"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            importCsvMutation.mutate();
          }}
          className="space-y-3"
        >
          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            aria-label="Contenu CSV"
            className="w-full rounded-control border border-control bg-surface p-2.5 font-mono text-xs text-ink"
          />
          <button
            type="submit"
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Lancer l Import et le Dedoublonnage
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(mergeDialogLeadId)}
        onClose={() => setMergeDialogLeadId(null)}
        title="Fusionner deux Prospects"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mergeMutation.mutate();
          }}
          className="space-y-3"
        >
          <label htmlFor="merge-sec" className="text-xs font-medium text-ink block">
            Selectionner le doublon a fusionner dans le dossier principal :
          </label>
          <select
            id="merge-sec"
            required
            value={secondaryMergeId}
            onChange={(e) => setSecondaryMergeId(e.target.value)}
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
          >
            <option value="">Choisir un prospect...</option>
            {(leadsQuery.data?.data || [])
              .filter((l: any) => l.id !== mergeDialogLeadId)
              .map((l: any) => (
                <option key={l.id} value={l.id}>
                  {l.reference} - {l.fullName} ({l.email || l.phone || '-'})
                </option>
              ))}
          </select>
          <button
            type="submit"
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Confirmer la Fusion
          </button>
        </form>
      </ModalDialog>
    </div>
  );
}
