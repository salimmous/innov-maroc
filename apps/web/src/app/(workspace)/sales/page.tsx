'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, downloadAuthenticatedBlob } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  ConfirmDialog,
  DataStateView,
  ModalDialog,
  PageHeader,
  PaginationBar,
  ResponsiveTable,
  SkeletonRows,
  StatusTag,
  formatMad,
} from '@/components/ui/primitives';
import {
  ExecutiveKpiStrip,
  FinancialAnalyticsPanels,
  RevenueAndCashFlowCharts,
} from '@/components/finance/finance-charts-and-overview';
import {
  ExpenseComposerModal,
  InvoiceComposerModal,
  PaymentRecordModal,
  QuotationComposerModal,
} from '@/components/finance/finance-modals';

type WorkspaceTab =
  | 'overview'
  | 'quotations'
  | 'invoices'
  | 'payments'
  | 'expenses'
  | 'analytics';

interface ConfirmActionState {
  title: string;
  description: string;
  confirmLabel: string;
  inputLabel?: string;
  inputPlaceholder?: string;
  inputRequired?: boolean;
  defaultInputValue?: string;
  onExecute: (inputValue: string) => Promise<void>;
}

function quotationStatusTone(status: string): 'ok' | 'warn' | 'err' | 'brand' | 'neutral' {
  switch (status) {
    case 'APPROVED':
    case 'ACCEPTED':
    case 'CONVERTED':
      return 'ok';
    case 'PENDING_APPROVAL':
    case 'SENT':
      return 'warn';
    case 'REJECTED':
    case 'EXPIRED':
      return 'err';
    default:
      return 'neutral';
  }
}

function quotationStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    DRAFT: 'Brouillon (DRAFT)',
    PENDING_APPROVAL: 'En attente approbation',
    APPROVED: 'Approuve',
    SENT: 'Envoye client',
    ACCEPTED: 'Accepte',
    REJECTED: 'Refuse',
    EXPIRED: 'Expire',
    CONVERTED: 'Converti en Facture',
  };
  return labels[status] || status;
}

function invoiceStatusTone(status: string): 'ok' | 'warn' | 'err' | 'brand' | 'neutral' {
  switch (status) {
    case 'PAID':
      return 'ok';
    case 'ISSUED':
    case 'SENT':
    case 'PARTIALLY_PAID':
      return 'warn';
    case 'OVERDUE':
    case 'CANCELLED':
      return 'err';
    case 'CREDITED':
      return 'brand';
    default:
      return 'neutral';
  }
}

function paymentMethodLabel(method: string): string {
  const labels: Record<string, string> = {
    BANK_TRANSFER: 'Virement bancaire',
    CHECK: 'Cheque',
    CARD: 'Carte bancaire',
    CASH: 'Especes',
    GATEWAY: 'Passerelle en ligne',
  };
  return labels[method] || method;
}

function expenseCategoryLabel(cat: string): string {
  const labels: Record<string, string> = {
    TRAINER_FEES: 'Honoraires Formateurs',
    VENUE_CATERING: 'Salles & Restauration',
    COURSE_MATERIALS: 'Supports Pedagogiques',
    TRAVEL_LOGISTICS: 'Deplacements & Logistique',
    MARKETING_ADS: 'Marketing & Acquisition',
    SOFTWARE_LICENSES: 'Licences & Cloud',
    OFFICE_OPERATIONS: 'Exploitation Siege',
    TAXES_FEES: 'Impots & Taxes',
    OTHER: 'Autre charge',
  };
  return labels[cat] || cat;
}

function buildQueryString(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '') {
      sp.set(k, String(v));
    }
  });
  const s = sp.toString();
  return s ? `?${s}` : '';
}

function extractItems(res: any): any[] {
  if (!res) return [];
  if (Array.isArray(res.data)) return res.data;
  if (Array.isArray(res.data?.items)) return res.data.items;
  return [];
}

const VALID_FINANCE_TABS: WorkspaceTab[] = [
  'overview',
  'quotations',
  'invoices',
  'payments',
  'expenses',
  'analytics',
];

export default function SalesFinanceWorkspacePage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { hasPermission } = useAuth();
  const canReadCrm = hasPermission('crm:read');
  const canReadTeam = hasPermission('team:read');
  const canReadTraining = hasPermission('training:read');
  const canApproveFinance = hasPermission('finance:approve');

  const paramTab = searchParams.get('tab') as WorkspaceTab | null;
  const paramStatus = searchParams.get('status') || '';

  const [tab, setTabState] = useState<WorkspaceTab>(
    paramTab && VALID_FINANCE_TABS.includes(paramTab) ? paramTab : 'overview',
  );
  const setTab = (next: WorkspaceTab) => {
    setTabState(next);
    router.replace(`/sales?tab=${next}`, { scroll: false });
  };

  useEffect(() => {
    if (paramTab && VALID_FINANCE_TABS.includes(paramTab) && paramTab !== tab) {
      setTabState(paramTab);
    }
  }, [paramTab, tab]);

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; message: string } | null>(
    null,
  );

  // Quotations filter & pagination state
  const [quoteSearch, setQuoteSearch] = useState('');
  const [quoteStatus, setQuoteStatus] = useState('');
  const [quotePage, setQuotePage] = useState(1);
  const [quotePageSize, setQuotePageSize] = useState(10);

  // Invoices filter & pagination state
  const [invSearch, setInvSearch] = useState('');
  const [invStatus, setInvStatus] = useState(paramStatus);
  const [invType, setInvType] = useState('');
  const [invPage, setInvPage] = useState(1);
  const [invPageSize, setInvPageSize] = useState(10);

  useEffect(() => {
    if (paramTab === 'invoices' && paramStatus) {
      setInvStatus(paramStatus);
    } else if (paramTab === 'quotations' && paramStatus) {
      setQuoteStatus(paramStatus);
    }
  }, [paramTab, paramStatus]);

  // Payments filter & pagination state
  const [paySearch, setPaySearch] = useState('');
  const [payVerificationFilter, setPayVerificationFilter] = useState('');
  const [payReconciledFilter, setPayReconciledFilter] = useState('');
  const [payMethodFilter, setPayMethodFilter] = useState('');
  const [payCustomerFilter, setPayCustomerFilter] = useState('');
  const [payPage, setPayPage] = useState(1);
  const [payPageSize, setPayPageSize] = useState(10);

  // Expenses filter & pagination state
  const [expSearch, setExpSearch] = useState('');
  const [expCategory, setExpCategory] = useState('');
  const [expStatus, setExpStatus] = useState('');
  const [expPage, setExpPage] = useState(1);
  const [expPageSize, setExpPageSize] = useState(10);

  // Composer modals
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [preselectedInvoice, setPreselectedInvoice] = useState<any | null>(null);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [taxModalOpen, setTaxModalOpen] = useState(false);
  const [taxForm, setTaxForm] = useState({
    code: '',
    name: '',
    ratePercent: '20',
    legalMention: 'TVA applicable selon le Code General des Impots marocain.',
    isDefault: false,
  });

  // Blocking confirmation dialog for consequential financial actions
  const [confirmState, setConfirmState] = useState<ConfirmActionState | null>(null);
  const [confirmInput, setConfirmInput] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Queries connected to PostgreSQL via NestJS Finance & CRM/ERP endpoints
  const overviewQuery = useQuery({
    queryKey: ['finance-overview', dateFrom, dateTo],
    queryFn: () =>
      apiFetch<any>(
        `/finance/overview${buildQueryString({ from: dateFrom, to: dateTo })}`,
      ),
  });

  const quotesQuery = useQuery({
    queryKey: [
      'finance-quotations',
      quotePage,
      quotePageSize,
      quoteSearch,
      quoteStatus,
      dateFrom,
      dateTo,
    ],
    queryFn: () =>
      apiFetch<any>(
        `/finance/quotations${buildQueryString({
          page: quotePage,
          pageSize: quotePageSize,
          search: quoteSearch,
          status: quoteStatus,
          from: dateFrom,
          to: dateTo,
        })}`,
      ),
  });

  const invoicesQuery = useQuery({
    queryKey: [
      'finance-invoices',
      invPage,
      invPageSize,
      invSearch,
      invStatus,
      invType,
      dateFrom,
      dateTo,
    ],
    queryFn: () =>
      apiFetch<any>(
        `/finance/invoices${buildQueryString({
          page: invPage,
          pageSize: invPageSize,
          search: invSearch,
          status: invStatus,
          invoiceType: invType,
          from: dateFrom,
          to: dateTo,
        })}`,
      ),
  });

  const openInvoicesLookupQuery = useQuery({
    queryKey: ['finance-open-invoices-lookup'],
    queryFn: () => apiFetch<any>('/finance/invoices?page=1&pageSize=100'),
  });

  const paymentsQuery = useQuery({
    queryKey: [
      'finance-payments',
      payPage,
      payPageSize,
      paySearch,
      payVerificationFilter,
      payReconciledFilter,
      payMethodFilter,
      payCustomerFilter,
      dateFrom,
      dateTo,
    ],
    queryFn: () =>
      apiFetch<any>(
        `/finance/payments${buildQueryString({
          page: payPage,
          pageSize: payPageSize,
          search: paySearch,
          verificationStatus: payVerificationFilter,
          reconciled: payReconciledFilter,
          paymentMethod: payMethodFilter,
          customerId: payCustomerFilter,
          from: dateFrom,
          to: dateTo,
        })}`,
      ),
  });

  const pendingPaymentsPreviewQuery = useQuery({
    queryKey: ['finance-pending-payments-preview'],
    queryFn: () =>
      apiFetch<any>(
        '/finance/payments?verificationStatus=PENDING_VERIFICATION&page=1&pageSize=5',
      ),
  });

  const expensesQuery = useQuery({
    queryKey: [
      'finance-expenses',
      expPage,
      expPageSize,
      expSearch,
      expCategory,
      expStatus,
      dateFrom,
      dateTo,
    ],
    queryFn: () =>
      apiFetch<any>(
        `/finance/expenses${buildQueryString({
          page: expPage,
          pageSize: expPageSize,
          search: expSearch,
          category: expCategory,
          status: expStatus,
          from: dateFrom,
          to: dateTo,
        })}`,
      ),
  });

  const taxesQuery = useQuery({
    queryKey: ['finance-taxes'],
    queryFn: () => apiFetch<any[]>('/finance/tax-configurations'),
  });

  const customersQuery = useQuery({
    queryKey: ['crm-customers-finance-select'],
    queryFn: () => apiFetch<any>('/crm/customers'),
    enabled: canReadCrm,
  });

  const employeesQuery = useQuery({
    queryKey: ['team-employees-finance-select'],
    queryFn: () => apiFetch<any>('/team/employees'),
    enabled: canReadTeam,
  });

  const programmesQuery = useQuery({
    queryKey: ['training-programmes-finance-select'],
    queryFn: () => apiFetch<any>('/training/programmes?page=1&pageSize=100'),
    enabled: canReadTraining,
  });

  const sessionsQuery = useQuery({
    queryKey: ['training-sessions-finance-select'],
    queryFn: () => apiFetch<any>('/training/sessions?page=1&pageSize=50'),
    enabled: canReadTraining,
  });

  const refreshFinanceWorkspace = () => {
    queryClient.invalidateQueries({ queryKey: ['finance-overview'] });
    queryClient.invalidateQueries({ queryKey: ['finance-quotations'] });
    queryClient.invalidateQueries({ queryKey: ['finance-invoices'] });
    queryClient.invalidateQueries({ queryKey: ['finance-open-invoices-lookup'] });
    queryClient.invalidateQueries({ queryKey: ['finance-payments'] });
    queryClient.invalidateQueries({ queryKey: ['finance-pending-payments-preview'] });
    queryClient.invalidateQueries({ queryKey: ['finance-expenses'] });
    queryClient.invalidateQueries({ queryKey: ['finance-taxes'] });
  };

  const notifyOk = (message: string) => setFeedback({ tone: 'ok', message });
  const notifyErr = (err: unknown) =>
    setFeedback({
      tone: 'err',
      message: err instanceof Error ? err.message : 'Une erreur est survenue.',
    });

  // Mutations
  const createQuoteMutation = useMutation({
    mutationFn: (payload: any) =>
      apiFetch('/finance/quotations', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setQuoteModalOpen(false);
      notifyOk(
        `Devis ${res.data.reference} enregistre (${quotationStatusLabel(res.data.status)}).`,
      );
      refreshFinanceWorkspace();
      setTab('quotations');
    },
    onError: notifyErr,
  });

  const createInvoiceMutation = useMutation({
    mutationFn: (payload: any) =>
      apiFetch('/finance/invoices', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setInvoiceModalOpen(false);
      notifyOk(`Facture ${res.data.reference} creee (${res.data.status}).`);
      refreshFinanceWorkspace();
      setTab('invoices');
    },
    onError: notifyErr,
  });

  const recordPaymentMutation = useMutation({
    mutationFn: (payload: any) =>
      apiFetch('/finance/payments', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setPaymentModalOpen(false);
      setPreselectedInvoice(null);
      notifyOk(
        `Reglement ${res.data.reference} place en file PENDING_VERIFICATION. La facture reste inchangee tant que le paiement n'est pas verifie.`,
      );
      refreshFinanceWorkspace();
      setTab('payments');
    },
    onError: notifyErr,
  });

  const createExpenseMutation = useMutation({
    mutationFn: (payload: any) =>
      apiFetch('/finance/expenses', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setExpenseModalOpen(false);
      notifyOk(`Charge ${res.data.reference} enregistree (${formatMad(res.data.totalTtc)}).`);
      refreshFinanceWorkspace();
      setTab('expenses');
    },
    onError: notifyErr,
  });

  const createTaxMutation = useMutation({
    mutationFn: () =>
      apiFetch('/finance/tax-configurations', {
        method: 'POST',
        body: JSON.stringify({
          code: taxForm.code,
          name: taxForm.name,
          ratePercent: Number(taxForm.ratePercent),
          legalMention: taxForm.legalMention,
          isDefault: taxForm.isDefault,
        }),
      }),
    onSuccess: (res) => {
      setTaxModalOpen(false);
      setTaxForm({
        code: '',
        name: '',
        ratePercent: '20',
        legalMention: 'TVA applicable selon le Code General des Impots marocain.',
        isDefault: false,
      });
      notifyOk(`Regime fiscal ${res.data.code} (${res.data.ratePercent}%) enregistre.`);
      refreshFinanceWorkspace();
    },
    onError: notifyErr,
  });

  const openConfirm = (cfg: ConfirmActionState) => {
    setConfirmInput(cfg.defaultInputValue || '');
    setConfirmState(cfg);
  };

  const handleConfirmSubmit = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.onExecute(confirmInput);
      setConfirmState(null);
      setConfirmInput('');
      refreshFinanceWorkspace();
    } catch (err) {
      notifyErr(err);
    } finally {
      setConfirmBusy(false);
    }
  };

  const handlePdfDownload = async (path: string, filename: string) => {
    try {
      await downloadAuthenticatedBlob(path, filename);
    } catch (err) {
      notifyErr(err);
    }
  };

  const overview = overviewQuery.data?.data;
  const quotations = extractItems(quotesQuery.data);
  const invoices = extractItems(invoicesQuery.data);
  const allOpenInvoices = extractItems(openInvoicesLookupQuery.data);
  const payments = extractItems(paymentsQuery.data);
  const pendingPaymentsPreview = extractItems(pendingPaymentsPreviewQuery.data);
  const expenses = extractItems(expensesQuery.data);
  const taxes = extractItems(taxesQuery.data);
  const customers = extractItems(customersQuery.data);
  const employees = extractItems(employeesQuery.data);
  const programmes = extractItems(programmesQuery.data);
  const sessions = extractItems(sessionsQuery.data);

  const selectedCustomerObj = useMemo(
    () => customers.find((c) => c.id === payCustomerFilter) || null,
    [customers, payCustomerFilter],
  );

  const tabs: Array<{ id: WorkspaceTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Synthese & Cash Flow' },
    {
      id: 'quotations',
      label: 'Devis & Propositions',
      count: quotesQuery.data?.meta?.total,
    },
    {
      id: 'invoices',
      label: 'Factures & Avoirs',
      count: invoicesQuery.data?.meta?.total,
    },
    {
      id: 'payments',
      label: 'Paiements & Rapprochement',
      count: overview?.unverifiedPaymentsCount || undefined,
    },
    {
      id: 'expenses',
      label: 'Charges & Depenses',
      count: expensesQuery.data?.meta?.total,
    },
    { id: 'analytics', label: 'Analytique, Fiscalite & Journal' },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Business & Finance"
        description="Devis commerciaux, factures legales marocaines (MAD / TVA), file de verification des paiements, rapprochement bancaire et charges."
        actions={
          <>
            <button
              type="button"
              onClick={() => setExpenseModalOpen(true)}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors"
            >
              + Charge
            </button>
            <button
              type="button"
              onClick={() => {
                setPreselectedInvoice(null);
                setPaymentModalOpen(true);
              }}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors"
            >
              + Saisir Reglement
            </button>
            <button
              type="button"
              onClick={() => setInvoiceModalOpen(true)}
              className="rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors"
            >
              + Nouvelle Facture
            </button>
            <button
              type="button"
              onClick={() => setQuoteModalOpen(true)}
              className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
            >
              + Nouveau Devis
            </button>
          </>
        }
      />

      {/* Compact Date Period Filter & Export Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-panel border border-edge bg-surface px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink">Periode d&apos;analyse :</span>
          <label className="inline-flex items-center gap-1.5 text-muted">
            <span>Du</span>
            <input
              type="date"
              aria-label="Date de debut"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setQuotePage(1);
                setInvPage(1);
                setPayPage(1);
                setExpPage(1);
              }}
              className="rounded-control border border-control bg-canvas px-2.5 py-1 text-xs text-ink"
            />
          </label>
          <label className="inline-flex items-center gap-1.5 text-muted">
            <span>Au</span>
            <input
              type="date"
              aria-label="Date de fin"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setQuotePage(1);
                setInvPage(1);
                setPayPage(1);
                setExpPage(1);
              }}
              className="rounded-control border border-control bg-canvas px-2.5 py-1 text-xs text-ink"
            />
          </label>
          {(dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
              }}
              className="rounded-control border border-edge px-2.5 py-1 text-xs font-medium text-muted hover:text-ink"
            >
              Reinitialiser dates
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted">Exports comptables :</span>
          <button
            type="button"
            onClick={() =>
              handlePdfDownload(
                `/reports/export${buildQueryString({
                  domain: 'finance',
                  format: 'csv',
                  from: dateFrom || undefined,
                  to: dateTo || undefined,
                })}`,
                'grand-livre-finance-innov-maroc.csv',
              )
            }
            className="rounded-control border border-control bg-canvas px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
          >
            CSV
          </button>
          <button
            type="button"
            onClick={() =>
              handlePdfDownload(
                `/reports/export${buildQueryString({
                  domain: 'finance',
                  format: 'xlsx',
                  from: dateFrom || undefined,
                  to: dateTo || undefined,
                })}`,
                'grand-livre-finance-innov-maroc.xls',
              )
            }
            className="rounded-control border border-control bg-canvas px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
          >
            Excel
          </button>
          <button
            type="button"
            onClick={() =>
              handlePdfDownload(
                `/reports/export${buildQueryString({
                  domain: 'finance',
                  format: 'pdf',
                  from: dateFrom || undefined,
                  to: dateTo || undefined,
                })}`,
                'rapport-financier-innov-maroc.pdf',
              )
            }
            className="rounded-control border border-control bg-canvas px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
          >
            Rapport PDF
          </button>
        </div>
      </div>

      {/* Operation Feedback Banner */}
      {feedback && (
        <div
          role={feedback.tone === 'err' ? 'alert' : 'status'}
          className="flex items-center justify-between gap-3 rounded-panel border border-edge bg-surface px-4 py-2.5 text-xs"
        >
          <div className="flex items-center gap-2">
            <StatusTag
              tone={feedback.tone === 'err' ? 'err' : 'ok'}
              label={feedback.tone === 'err' ? 'Erreur' : 'Confirmation'}
            />
            <span className="font-medium text-ink">{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-muted underline hover:text-ink min-h-0 py-0.5"
          >
            Fermer
          </button>
        </div>
      )}

      {/* Executive Financial Overview Strip */}
      {overviewQuery.isLoading ? (
        <SkeletonRows
          rows={2}
          label="Calcul des agregats financiers et soldes clients depuis PostgreSQL..."
        />
      ) : (
        <ExecutiveKpiStrip
          overview={overview}
          onJumpToVerification={() => {
            setPayVerificationFilter('PENDING_VERIFICATION');
            setPayReconciledFilter('');
            setPayPage(1);
            setTab('payments');
          }}
          onJumpToOverdue={() => {
            setInvStatus('OVERDUE');
            setInvPage(1);
            setTab('invoices');
          }}
        />
      )}

      {/* Accessible Single-Row Tablist with Non-Color-Only Shape Underline */}
      <div className="finance-tablist" role="tablist" aria-label="Sections gestion financiere">
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className="finance-tab"
          >
            {t.label}
            {t.count !== undefined && t.count > 0 ? ` (${t.count})` : ''}
          </button>
        ))}
      </div>

      {/* TAB 1: EXECUTIVE OVERVIEW & ACTION QUEUES */}
      {tab === 'overview' && (
        <div
          id="panel-overview"
          role="tabpanel"
          aria-labelledby="tab-overview"
          className="space-y-4"
        >
          <RevenueAndCashFlowCharts overview={overview} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Queue 1: Pending Payment Verification */}
            <section className="rounded-panel border border-edge bg-surface p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    File de Controle : Reglements en Attente de Verification
                  </h2>
                  <p className="text-xs text-muted">
                    Aucun paiement non verifie n&apos;impacte le chiffre d&apos;affaires ni le solde facture.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPayVerificationFilter('PENDING_VERIFICATION');
                    setTab('payments');
                  }}
                  className="rounded-control border border-control px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                >
                  Voir tout
                </button>
              </div>

              {pendingPaymentsPreview.length === 0 ? (
                <div className="rounded-control border border-edge bg-canvas p-4 text-xs text-muted">
                  Aucun reglement en attente de verification. Tous les encaissements recus sont controles.
                </div>
              ) : (
                <ResponsiveTable
                  caption="Reglements en attente de controle"
                  headers={['Ref.', 'Client / Facture', 'Montant', 'Mode', 'Controle']}
                >
                  {pendingPaymentsPreview.map((p: any) => (
                    <tr key={p.id}>
                      <td data-label="Ref." className="px-3 py-2 font-mono text-xs font-semibold text-ink">
                        {p.reference}
                      </td>
                      <td data-label="Client / Facture" className="px-3 py-2 text-xs">
                        <div className="font-medium text-ink">{p.customer?.displayName}</div>
                        <div className="font-mono text-[11px] text-muted">{p.invoice?.reference}</div>
                      </td>
                      <td data-label="Montant" className="px-3 py-2 font-mono text-xs font-semibold text-ink">
                        {formatMad(p.amountMad)}
                      </td>
                      <td data-label="Mode" className="px-3 py-2 text-xs text-muted">
                        {paymentMethodLabel(p.paymentMethod)}
                      </td>
                      <td data-label="Controle" className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() =>
                            openConfirm({
                              title: `Verifier l'encaissement ${p.reference}`,
                              description: `Confirmez-vous la reception effective de ${formatMad(p.amountMad)} sur la facture ${p.invoice?.reference} ? Un recu officiel numerote sera emis et le solde client sera mis a jour.`,
                              confirmLabel: 'Certifier et Emettre Recu',
                              onExecute: async () => {
                                const res = await apiFetch(`/finance/payments/${p.id}/verify`, {
                                  method: 'POST',
                                  body: JSON.stringify({ approve: true }),
                                });
                                notifyOk(
                                  `Paiement verifie (Recu ${res.data.receiptNumber}). Facture ${res.data.invoice.reference}: ${res.data.invoice.status}.`,
                                );
                              },
                            })
                          }
                          className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                        >
                          Verifier
                        </button>
                      </td>
                    </tr>
                  ))}
                </ResponsiveTable>
              )}
            </section>

            {/* Queue 2: Open & Overdue Receivables */}
            <section className="rounded-panel border border-edge bg-surface p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    Creances Clients Ouvertes & Echeances de Reglement
                  </h2>
                  <p className="text-xs text-muted">
                    Suivi direct des soldes restants a recouvrer et encaissements partiels.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('invoices')}
                  className="rounded-control border border-control px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                >
                  Toutes les factures
                </button>
              </div>

              {allOpenInvoices.filter(
                (i: any) => i.invoiceType === 'INVOICE' && Number(i.balanceDueMad) > 0,
              ).length === 0 ? (
                <div className="rounded-control border border-edge bg-canvas p-4 text-xs text-muted">
                  Aucune facture ouverte avec solde restant du.
                </div>
              ) : (
                <ResponsiveTable
                  caption="Factures ouvertes a recouvrer"
                  headers={['Facture', 'Client', 'Echeance', 'Solde Du', 'Action']}
                >
                  {allOpenInvoices
                    .filter((i: any) => i.invoiceType === 'INVOICE' && Number(i.balanceDueMad) > 0)
                    .slice(0, 5)
                    .map((inv: any) => (
                      <tr key={inv.id}>
                        <td data-label="Facture" className="px-3 py-2 font-mono text-xs font-semibold text-ink">
                          {inv.reference}
                        </td>
                        <td data-label="Client" className="px-3 py-2 text-xs font-medium text-ink">
                          {inv.customer?.displayName}
                        </td>
                        <td data-label="Echeance" className="px-3 py-2 font-mono text-xs text-muted">
                          {new Date(inv.dueDate).toLocaleDateString('fr-MA')}
                        </td>
                        <td data-label="Solde Du" className="px-3 py-2 font-mono text-xs font-semibold text-ink">
                          {formatMad(inv.balanceDueMad)}
                        </td>
                        <td data-label="Action" className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPreselectedInvoice(inv);
                              setPaymentModalOpen(true);
                            }}
                            className="rounded-control border border-control px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                          >
                            Encaisser
                          </button>
                        </td>
                      </tr>
                    ))}
                </ResponsiveTable>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: QUOTATIONS MANAGEMENT */}
      {tab === 'quotations' && (
        <div
          id="panel-quotations"
          role="tabpanel"
          aria-labelledby="tab-quotations"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-panel border border-edge bg-surface p-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <input
                type="search"
                aria-label="Rechercher un devis"
                value={quoteSearch}
                onChange={(e) => {
                  setQuoteSearch(e.target.value);
                  setQuotePage(1);
                }}
                placeholder="Rechercher par reference DEV-, client, entreprise..."
                className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink w-full sm:w-72"
              />
              <select
                aria-label="Filtrer par statut de devis"
                value={quoteStatus}
                onChange={(e) => {
                  setQuoteStatus(e.target.value);
                  setQuotePage(1);
                }}
                className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
              >
                <option value="">Tous les statuts (8)</option>
                <option value="DRAFT">Draft (Brouillon)</option>
                <option value="PENDING_APPROVAL">Pending Approval (En attente)</option>
                <option value="APPROVED">Approved (Approuve)</option>
                <option value="SENT">Sent (Envoye)</option>
                <option value="ACCEPTED">Accepted (Accepte)</option>
                <option value="REJECTED">Rejected (Refuse)</option>
                <option value="EXPIRED">Expired (Expire)</option>
                <option value="CONVERTED">Converted to Invoice (Converti)</option>
              </select>
              {(quoteSearch || quoteStatus) && (
                <button
                  type="button"
                  onClick={() => {
                    setQuoteSearch('');
                    setQuoteStatus('');
                    setQuotePage(1);
                  }}
                  className="text-xs text-muted underline hover:text-ink px-2"
                >
                  Effacer filtres
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setQuoteModalOpen(true)}
              className="rounded-control bg-brand px-3 py-1.5 text-xs font-semibold text-brand-ink"
            >
              + Creer un Devis
            </button>
          </div>

          <DataStateView
            loading={quotesQuery.isLoading}
            skeletonRows={5}
            error={quotesQuery.error as Error | null}
            onRetry={() => quotesQuery.refetch()}
            empty={quotations.length === 0}
            emptyTitle="Aucun devis commercial sur ce perimetre"
            emptyDescription="Creez une proposition chiffree rattachee a un client CRM et un programme INNOV MAROC, ou elargissez vos criteres de recherche."
            emptyActionLabel="+ Nouveau Devis (MAD)"
            onEmptyAction={() => setQuoteModalOpen(true)}
          >
            <ResponsiveTable
              caption="Table complete des devis commerciaux"
              headers={[
                'Reference',
                'Client',
                'Entreprise',
                'Creation',
                'Expiration',
                'Montant HT',
                'TVA',
                'Total TTC',
                'Statut',
                'Collaborateur',
                'Actions',
              ]}
            >
              {quotations.map((q: any) => (
                <tr key={q.id}>
                  <td data-label="Reference" className="px-3 py-2.5 font-mono text-xs font-semibold text-ink whitespace-nowrap">
                    <div>{q.reference}</div>
                    {q.csfMention && (
                      <span className="text-[10px] font-sans text-muted">Eligible CSF</span>
                    )}
                  </td>
                  <td data-label="Client" className="px-3 py-2.5 text-xs font-medium text-ink">
                    <div>{q.customer?.displayName}</div>
                    <div className="font-mono text-[11px] text-muted">{q.customer?.customerCode}</div>
                  </td>
                  <td data-label="Entreprise" className="px-3 py-2.5 text-xs text-muted">
                    {q.company?.name || q.customer?.company?.name || 'Particulier / Direct'}
                  </td>
                  <td data-label="Creation" className="px-3 py-2.5 font-mono text-xs text-muted whitespace-nowrap">
                    {new Date(q.issueDate).toLocaleDateString('fr-MA')}
                  </td>
                  <td data-label="Expiration" className="px-3 py-2.5 font-mono text-xs text-muted whitespace-nowrap">
                    {new Date(q.validUntil).toLocaleDateString('fr-MA')}
                  </td>
                  <td data-label="Montant HT" className="px-3 py-2.5 font-mono text-xs text-ink whitespace-nowrap">
                    {formatMad(q.subtotalHt)}
                  </td>
                  <td data-label="TVA" className="px-3 py-2.5 font-mono text-xs text-muted whitespace-nowrap">
                    {formatMad(q.taxAmount)} ({Number(q.taxRatePercent)}%)
                  </td>
                  <td data-label="Total TTC" className="px-3 py-2.5 font-mono text-xs font-semibold text-ink whitespace-nowrap">
                    {formatMad(q.totalTtc)}
                  </td>
                  <td data-label="Statut" className="px-3 py-2.5">
                    <StatusTag
                      tone={quotationStatusTone(q.status)}
                      label={quotationStatusLabel(q.status)}
                    />
                  </td>
                  <td data-label="Collaborateur" className="px-3 py-2.5 text-xs text-muted">
                    {q.assignedEmployee
                      ? `${q.assignedEmployee.firstName} ${q.assignedEmployee.lastName}`
                      : 'Direction'}
                  </td>
                  <td data-label="Actions" className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          handlePdfDownload(
                            `/finance/quotations/${q.id}/pdf`,
                            `${q.reference}.pdf`,
                          )
                        }
                        className="rounded-control border border-control px-2 py-1 text-xs font-medium text-ink hover:bg-elevated"
                      >
                        PDF
                      </button>

                      {q.status === 'DRAFT' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiFetch(`/finance/quotations/${q.id}/status`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'PENDING_APPROVAL' }),
                              });
                              notifyOk(`Devis ${q.reference} soumis pour approbation.`);
                              refreshFinanceWorkspace();
                            } catch (err) {
                              notifyErr(err);
                            }
                          }}
                          className="rounded-control bg-brand px-2.5 py-1 text-xs font-medium text-brand-ink"
                        >
                          Soumettre
                        </button>
                      )}

                      {q.status === 'PENDING_APPROVAL' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              openConfirm({
                                title: `Approuver le devis ${q.reference}`,
                                description: `Valider officiellement le devis ${q.reference} d'un montant de ${formatMad(q.totalTtc)} pour ${q.customer?.displayName} ?`,
                                confirmLabel: 'Approuver le Devis',
                                onExecute: async () => {
                                  await apiFetch(`/finance/quotations/${q.id}/approve`, {
                                    method: 'POST',
                                    body: JSON.stringify({ markSent: false }),
                                  });
                                  notifyOk(`Devis ${q.reference} approuve.`);
                                },
                              })
                            }
                            className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                          >
                            Approuver
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openConfirm({
                                title: `Refuser le devis ${q.reference}`,
                                description: 'Indiquez le motif du refus commercial ou tarifaire.',
                                confirmLabel: 'Confirmer le Refus',
                                inputLabel: 'Motif du rejet',
                                inputPlaceholder: 'Ex: Budget client revise...',
                                inputRequired: true,
                                onExecute: async (notes) => {
                                  await apiFetch(`/finance/quotations/${q.id}/status`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ status: 'REJECTED', notes }),
                                  });
                                  notifyOk(`Devis ${q.reference} marque comme refuse.`);
                                },
                              })
                            }
                            className="rounded-control border border-edge px-2 py-1 text-xs text-muted hover:text-ink"
                          >
                            Refuser
                          </button>
                        </>
                      )}

                      {q.status === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiFetch(`/finance/quotations/${q.id}/status`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'SENT' }),
                              });
                              notifyOk(`Devis ${q.reference} marque comme envoye au client.`);
                              refreshFinanceWorkspace();
                            } catch (err) {
                              notifyErr(err);
                            }
                          }}
                          className="rounded-control border border-control px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                        >
                          Marquer Envoye
                        </button>
                      )}

                      {q.status === 'SENT' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiFetch(`/finance/quotations/${q.id}/status`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'ACCEPTED' }),
                              });
                              notifyOk(`Devis ${q.reference} accepte par le client.`);
                              refreshFinanceWorkspace();
                            } catch (err) {
                              notifyErr(err);
                            }
                          }}
                          className="rounded-control border border-control px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                        >
                          Marquer Accepte
                        </button>
                      )}

                      {(q.status === 'APPROVED' ||
                        q.status === 'SENT' ||
                        q.status === 'ACCEPTED') && (
                        <button
                          type="button"
                          onClick={() =>
                            openConfirm({
                              title: `Convertir ${q.reference} en Facture Legale`,
                              description: `Cette action va emettre une facture officielle numerotee de ${formatMad(q.totalTtc)} et passer le devis au statut CONVERTED.`,
                              confirmLabel: 'Emettre la Facture',
                              inputLabel: 'Conditions de reglement sur facture',
                              inputPlaceholder: '30 jours date de facture',
                              defaultInputValue: '30 jours date de facture',
                              onExecute: async (paymentTerms) => {
                                const res = await apiFetch(
                                  `/finance/quotations/${q.id}/convert-to-invoice`,
                                  {
                                    method: 'POST',
                                    body: JSON.stringify({
                                      dueInDays: 30,
                                      paymentTerms: paymentTerms || '30 jours date de facture',
                                    }),
                                  },
                                );
                                notifyOk(
                                  `Facture ${res.data.reference} emise depuis le devis ${q.reference}.`,
                                );
                                setTab('invoices');
                              },
                            })
                          }
                          className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                        >
                          Convertir Facture
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </ResponsiveTable>

            <PaginationBar
              meta={quotesQuery.data?.meta}
              page={quotePage}
              pageSize={quotePageSize}
              onPageChange={setQuotePage}
              onPageSizeChange={(s) => {
                setQuotePageSize(s);
                setQuotePage(1);
              }}
            />
          </DataStateView>
        </div>
      )}

      {/* TAB 3: INVOICE MANAGEMENT */}
      {tab === 'invoices' && (
        <div
          id="panel-invoices"
          role="tabpanel"
          aria-labelledby="tab-invoices"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-panel border border-edge bg-surface p-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <input
                type="search"
                aria-label="Rechercher une facture"
                value={invSearch}
                onChange={(e) => {
                  setInvSearch(e.target.value);
                  setInvPage(1);
                }}
                placeholder="Rechercher FAC- / AVO-, client, entreprise..."
                className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink w-full sm:w-64"
              />
              <select
                aria-label="Filtrer par statut facture"
                value={invStatus}
                onChange={(e) => {
                  setInvStatus(e.target.value);
                  setInvPage(1);
                }}
                className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
              >
                <option value="">Tous les statuts</option>
                <option value="DRAFT">Brouillon (DRAFT)</option>
                <option value="ISSUED">Emise (ISSUED)</option>
                <option value="SENT">Envoyee (SENT)</option>
                <option value="PARTIALLY_PAID">Paiement partiel (PARTIALLY_PAID)</option>
                <option value="PAID">Soldee verifiee (PAID)</option>
                <option value="OVERDUE">Echue en retard (OVERDUE)</option>
                <option value="CREDITED">Avoir emis (CREDITED)</option>
                <option value="CANCELLED">Annulee (CANCELLED)</option>
              </select>
              <select
                aria-label="Filtrer par type de piece"
                value={invType}
                onChange={(e) => {
                  setInvType(e.target.value);
                  setInvPage(1);
                }}
                className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
              >
                <option value="">Factures & Avoirs</option>
                <option value="INVOICE">Factures (FAC)</option>
                <option value="CREDIT_NOTE">Factures d&apos;Avoir (AVO)</option>
              </select>
              {(invSearch || invStatus || invType) && (
                <button
                  type="button"
                  onClick={() => {
                    setInvSearch('');
                    setInvStatus('');
                    setInvType('');
                    setInvPage(1);
                  }}
                  className="text-xs text-muted underline hover:text-ink px-2"
                >
                  Reinitialiser
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setInvoiceModalOpen(true)}
              className="rounded-control bg-brand px-3 py-1.5 text-xs font-semibold text-brand-ink"
            >
              + Emettre une Facture
            </button>
          </div>

          <DataStateView
            loading={invoicesQuery.isLoading}
            skeletonRows={5}
            error={invoicesQuery.error as Error | null}
            onRetry={() => invoicesQuery.refetch()}
            empty={invoices.length === 0}
            emptyTitle="Aucune piece de facturation trouvee"
            emptyDescription="Emettez une facture directe ou convertissez un devis approuve pour generer votre facturation numerotee."
            emptyActionLabel="+ Nouvelle Facture"
            onEmptyAction={() => setInvoiceModalOpen(true)}
          >
            <ResponsiveTable
              caption="Registre des factures et avoirs"
              headers={[
                'Reference',
                'Client / Entreprise',
                'Formation / Service',
                'Emission & Echeance',
                'HT / TVA',
                'Total TTC',
                'Paye Verifie',
                'Solde Restant',
                'Statut',
                'Actions',
              ]}
            >
              {invoices.map((inv: any) => (
                <tr key={inv.id}>
                  <td data-label="Reference" className="px-3 py-2.5 font-mono text-xs font-semibold text-ink whitespace-nowrap">
                    <div>{inv.reference}</div>
                    <div className="text-[10px] font-sans text-muted">
                      {inv.invoiceType === 'CREDIT_NOTE' ? 'Facture d Avoir' : inv.paymentTerms}
                    </div>
                  </td>
                  <td data-label="Client" className="px-3 py-2.5 text-xs">
                    <div className="font-medium text-ink">{inv.customer?.displayName}</div>
                    <div className="text-[11px] text-muted">
                      {inv.company?.name || inv.customer?.customerCode}
                    </div>
                  </td>
                  <td data-label="Formation" className="px-3 py-2.5 text-xs text-muted">
                    {inv.relatedProgramme ? (
                      <div>
                        <span className="font-mono text-ink">{inv.relatedProgramme.reference}</span>{' '}
                        - {inv.relatedProgramme.title.slice(0, 34)}
                      </div>
                    ) : (
                      <span>{inv.items?.[0]?.description?.slice(0, 40) || 'Prestation Conseil'}</span>
                    )}
                  </td>
                  <td data-label="Echeance" className="px-3 py-2.5 font-mono text-xs text-muted whitespace-nowrap">
                    <div>Emise: {new Date(inv.issueDate).toLocaleDateString('fr-MA')}</div>
                    <div>Ech.: {new Date(inv.dueDate).toLocaleDateString('fr-MA')}</div>
                  </td>
                  <td data-label="HT / TVA" className="px-3 py-2.5 font-mono text-xs text-muted whitespace-nowrap">
                    <div>HT: {formatMad(inv.subtotalHt)}</div>
                    <div>
                      TVA ({Number(inv.taxRatePercent)}%): {formatMad(inv.taxAmount)}
                    </div>
                  </td>
                  <td data-label="Total TTC" className="px-3 py-2.5 font-mono text-xs font-semibold text-ink whitespace-nowrap">
                    {formatMad(inv.totalTtc)}
                  </td>
                  <td data-label="Paye Verifie" className="px-3 py-2.5 font-mono text-xs text-ink whitespace-nowrap">
                    {formatMad(inv.paidAmountMad)}
                  </td>
                  <td data-label="Solde Restant" className="px-3 py-2.5 font-mono text-xs font-semibold text-ink whitespace-nowrap">
                    {formatMad(inv.balanceDueMad)}
                  </td>
                  <td data-label="Statut" className="px-3 py-2.5">
                    <StatusTag tone={invoiceStatusTone(inv.status)} label={inv.status} />
                  </td>
                  <td data-label="Actions" className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          handlePdfDownload(
                            `/finance/invoices/${inv.id}/pdf`,
                            `${inv.reference}.pdf`,
                          )
                        }
                        className="rounded-control border border-control px-2 py-1 text-xs font-medium text-ink hover:bg-elevated"
                      >
                        PDF
                      </button>

                      {inv.status === 'DRAFT' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiFetch(`/finance/invoices/${inv.id}/status`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'ISSUED' }),
                              });
                              notifyOk(`Facture ${inv.reference} emise officiellement.`);
                              refreshFinanceWorkspace();
                            } catch (err) {
                              notifyErr(err);
                            }
                          }}
                          className="rounded-control bg-brand px-2.5 py-1 text-xs font-medium text-brand-ink"
                        >
                          Emettre
                        </button>
                      )}

                      {inv.invoiceType === 'INVOICE' &&
                        inv.status !== 'DRAFT' &&
                        inv.status !== 'CREDITED' &&
                        inv.status !== 'CANCELLED' &&
                        Number(inv.balanceDueMad) > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPreselectedInvoice(inv);
                              setPaymentModalOpen(true);
                            }}
                            className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                          >
                            Encaisser
                          </button>
                        )}

                      {inv.invoiceType === 'INVOICE' &&
                        inv.status !== 'CREDITED' &&
                        inv.status !== 'CANCELLED' && (
                          <button
                            type="button"
                            onClick={() =>
                              openConfirm({
                                title: `Emettre un Avoir sur ${inv.reference}`,
                                description: `Cette operation cree une facture d'avoir legale (AVO-) annulant le solde restant de ${inv.reference}.`,
                                confirmLabel: 'Emettre Facture d Avoir',
                                inputLabel: 'Motif comptable de l avoir',
                                inputPlaceholder: 'Ex: Report de session intra-entreprise...',
                                inputRequired: true,
                                onExecute: async (reason) => {
                                  const res = await apiFetch(
                                    `/finance/invoices/${inv.id}/credit-note`,
                                    {
                                      method: 'POST',
                                      body: JSON.stringify({ reason }),
                                    },
                                  );
                                  notifyOk(`Facture d'avoir ${res.data.reference} emise.`);
                                },
                              })
                            }
                            className="rounded-control border border-edge px-2 py-1 text-xs text-muted hover:text-ink"
                          >
                            Avoir
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </ResponsiveTable>

            <PaginationBar
              meta={invoicesQuery.data?.meta}
              page={invPage}
              pageSize={invPageSize}
              onPageChange={setInvPage}
              onPageSizeChange={(s) => {
                setInvPageSize(s);
                setInvPage(1);
              }}
            />
          </DataStateView>
        </div>
      )}

      {/* TAB 4: PAYMENTS, VERIFICATION QUEUE & BANK RECONCILIATION */}
      {tab === 'payments' && (
        <div
          id="panel-payments"
          role="tabpanel"
          aria-labelledby="tab-payments"
          className="space-y-3"
        >
          {/* Queue Mode Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-panel border border-edge bg-surface p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setPayVerificationFilter('');
                  setPayReconciledFilter('');
                  setPayPage(1);
                }}
                className={`rounded-control px-3 py-1.5 text-xs font-semibold ${
                  !payVerificationFilter && !payReconciledFilter
                    ? 'bg-brand text-brand-ink'
                    : 'border border-edge bg-canvas text-ink'
                }`}
              >
                Tous les reglements
              </button>
              <button
                type="button"
                onClick={() => {
                  setPayVerificationFilter('PENDING_VERIFICATION');
                  setPayReconciledFilter('');
                  setPayPage(1);
                }}
                className={`rounded-control px-3 py-1.5 text-xs font-semibold ${
                  payVerificationFilter === 'PENDING_VERIFICATION'
                    ? 'bg-brand text-brand-ink'
                    : 'border border-edge bg-canvas text-ink'
                }`}
              >
                File de Verification ({overview?.unverifiedPaymentsCount ?? 0})
              </button>
              <button
                type="button"
                onClick={() => {
                  setPayVerificationFilter('VERIFIED');
                  setPayReconciledFilter('false');
                  setPayPage(1);
                }}
                className={`rounded-control px-3 py-1.5 text-xs font-semibold ${
                  payVerificationFilter === 'VERIFIED' && payReconciledFilter === 'false'
                    ? 'bg-brand text-brand-ink'
                    : 'border border-edge bg-canvas text-ink'
                }`}
              >
                A Rapprocher ({overview?.unreconciledPaymentsCount ?? 0})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                aria-label="Rechercher un paiement"
                value={paySearch}
                onChange={(e) => {
                  setPaySearch(e.target.value);
                  setPayPage(1);
                }}
                placeholder="PAY-, REC-, N° transaction, facture..."
                className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink w-56"
              />
              <select
                aria-label="Mode de paiement"
                value={payMethodFilter}
                onChange={(e) => {
                  setPayMethodFilter(e.target.value);
                  setPayPage(1);
                }}
                className="rounded-control border border-control bg-canvas px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="">Tous les modes</option>
                <option value="BANK_TRANSFER">Virement bancaire</option>
                <option value="CHECK">Cheque</option>
                <option value="CARD">Carte bancaire</option>
                <option value="CASH">Especes</option>
                <option value="GATEWAY">Passerelle</option>
              </select>
              <select
                aria-label="Historique client"
                value={payCustomerFilter}
                onChange={(e) => {
                  setPayCustomerFilter(e.target.value);
                  setPayPage(1);
                }}
                className="rounded-control border border-control bg-canvas px-2.5 py-1.5 text-xs text-ink max-w-[210px]"
              >
                <option value="">Tous les clients (Historique)</option>
                {customers.map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {c.customerCode} - {c.displayName}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setPreselectedInvoice(null);
                  setPaymentModalOpen(true);
                }}
                className="rounded-control bg-brand px-3 py-1.5 text-xs font-semibold text-brand-ink"
              >
                + Saisir Reglement
              </button>
            </div>
          </div>

          {selectedCustomerObj && (
            <div className="flex items-center justify-between gap-2 rounded-control border border-edge bg-elevated px-3.5 py-2 text-xs">
              <span>
                Historique des reglements filtre pour le compte client :{' '}
                <strong className="text-ink">
                  {selectedCustomerObj.customerCode} - {selectedCustomerObj.displayName}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setPayCustomerFilter('')}
                className="text-xs font-medium underline text-ink"
              >
                Afficher tous les clients
              </button>
            </div>
          )}

          <DataStateView
            loading={paymentsQuery.isLoading}
            skeletonRows={5}
            error={paymentsQuery.error as Error | null}
            onRetry={() => paymentsQuery.refetch()}
            empty={payments.length === 0}
            emptyTitle="Aucun reglement sur cette vue"
            emptyDescription="Enregistrez un encaissement client ou changez de filtre de verification / rapprochement."
            emptyActionLabel="+ Enregistrer un Reglement"
            onEmptyAction={() => setPaymentModalOpen(true)}
          >
            <ResponsiveTable
              caption="Journal des paiements, recus et rapprochements bancaires"
              headers={[
                'Ref. / Recu',
                'Client',
                'Facture',
                'Date',
                'Mode & Ref. Transaction',
                'Montant MAD',
                'Verification',
                'Rapprochement Bancaire',
                'Actions',
              ]}
            >
              {payments.map((p: any) => (
                <tr key={p.id}>
                  <td data-label="Ref. / Recu" className="px-3 py-2.5 font-mono text-xs font-semibold text-ink whitespace-nowrap">
                    <div>{p.reference}</div>
                    {p.receiptNumber && (
                      <div className="text-[11px] text-muted">Recu: {p.receiptNumber}</div>
                    )}
                  </td>
                  <td data-label="Client" className="px-3 py-2.5 text-xs">
                    <div className="font-medium text-ink">{p.customer?.displayName}</div>
                    <div className="font-mono text-[11px] text-muted">{p.customer?.customerCode}</div>
                  </td>
                  <td data-label="Facture" className="px-3 py-2.5 font-mono text-xs text-ink whitespace-nowrap">
                    <div>{p.invoice?.reference}</div>
                    <div className="text-[11px] text-muted">
                      Reste: {formatMad(p.invoice?.balanceDueMad)}
                    </div>
                  </td>
                  <td data-label="Date" className="px-3 py-2.5 font-mono text-xs text-muted whitespace-nowrap">
                    {new Date(p.paidAt).toLocaleDateString('fr-MA')}
                  </td>
                  <td data-label="Mode & Transaction" className="px-3 py-2.5 text-xs">
                    <div className="font-medium text-ink">
                      {paymentMethodLabel(p.paymentMethod)}
                    </div>
                    <div className="font-mono text-[11px] text-muted">
                      {p.transactionRef || 'Sans ref. externe'}
                    </div>
                  </td>
                  <td data-label="Montant MAD" className="px-3 py-2.5 font-mono text-xs font-semibold text-ink whitespace-nowrap">
                    {formatMad(p.amountMad)}
                  </td>
                  <td data-label="Verification" className="px-3 py-2.5">
                    <StatusTag
                      tone={
                        p.verificationStatus === 'VERIFIED'
                          ? 'ok'
                          : p.verificationStatus === 'REJECTED'
                            ? 'err'
                            : 'warn'
                      }
                      label={p.verificationStatus}
                    />
                  </td>
                  <td data-label="Rapprochement" className="px-3 py-2.5 text-xs">
                    {p.reconciled ? (
                      <div>
                        <StatusTag tone="ok" label="Rapproche" />
                        <div className="font-mono text-[11px] text-muted mt-0.5">
                          {p.bankStatementRef}
                        </div>
                      </div>
                    ) : (
                      <StatusTag tone="neutral" label="Non rapproche" />
                    )}
                  </td>
                  <td data-label="Actions" className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {p.verificationStatus === 'PENDING_VERIFICATION' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              openConfirm({
                                title: `Certifier le reglement ${p.reference}`,
                                description: `Confirmez-vous l'encaissement effectif de ${formatMad(p.amountMad)} (${paymentMethodLabel(p.paymentMethod)}) sur la facture ${p.invoice?.reference} ?`,
                                confirmLabel: 'Verifier et Emettre Recu',
                                onExecute: async () => {
                                  const res = await apiFetch(
                                    `/finance/payments/${p.id}/verify`,
                                    {
                                      method: 'POST',
                                      body: JSON.stringify({ approve: true }),
                                    },
                                  );
                                  notifyOk(
                                    `Paiement certifie (Recu ${res.data.receiptNumber}). Statut facture: ${res.data.invoice.status}.`,
                                  );
                                },
                              })
                            }
                            className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                          >
                            Verifier
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openConfirm({
                                title: `Rejeter le reglement ${p.reference}`,
                                description:
                                  'Le reglement sera marque REJECTED et le solde de la facture restera intact.',
                                confirmLabel: 'Rejeter le Paiement',
                                inputLabel: 'Motif du rejet tresorerie',
                                inputPlaceholder: 'Ex: Avis de virement invalide ou cheque impaye',
                                inputRequired: true,
                                onExecute: async (rejectionReason) => {
                                  await apiFetch(`/finance/payments/${p.id}/verify`, {
                                    method: 'POST',
                                    body: JSON.stringify({
                                      approve: false,
                                      rejectionReason,
                                    }),
                                  });
                                  notifyOk(`Reglement ${p.reference} rejete.`);
                                },
                              })
                            }
                            className="rounded-control border border-edge px-2 py-1 text-xs text-muted hover:text-ink"
                          >
                            Rejeter
                          </button>
                        </>
                      )}

                      {p.verificationStatus === 'VERIFIED' && (
                        <button
                          type="button"
                          onClick={() =>
                            handlePdfDownload(
                              `/finance/payments/${p.id}/receipt-pdf`,
                              `${p.receiptNumber || p.reference}.pdf`,
                            )
                          }
                          className="rounded-control border border-control px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                        >
                          Recu PDF
                        </button>
                      )}

                      {p.verificationStatus === 'VERIFIED' && !p.reconciled && (
                        <button
                          type="button"
                          onClick={() =>
                            openConfirm({
                              title: `Rapprochement bancaire ${p.reference}`,
                              description: `Rapprocher ce paiement verifie de ${formatMad(p.amountMad)} avec une ligne du releve bancaire INNOV MAROC.`,
                              confirmLabel: 'Valider Rapprochement',
                              inputLabel: 'Reference du releve bancaire',
                              inputPlaceholder: 'Ex: REL-ATTIJARI-2026-11-L42',
                              inputRequired: true,
                              onExecute: async (bankStatementRef) => {
                                await apiFetch(`/finance/payments/${p.id}/reconcile`, {
                                  method: 'POST',
                                  body: JSON.stringify({ bankStatementRef }),
                                });
                                notifyOk(
                                  `Paiement ${p.reference} rapproche sur releve ${bankStatementRef}.`,
                                );
                              },
                            })
                          }
                          className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                        >
                          Rapprocher
                        </button>
                      )}

                      {canApproveFinance &&
                        p.verificationStatus === 'VERIFIED' &&
                        Number(p.amountMad || 0) > Number(p.refundedAmountMad || 0) && (
                          <button
                            type="button"
                            onClick={() =>
                              openConfirm({
                                title: `Rembourser le paiement ${p.reference}`,
                                description: `Montant maximal remboursable: ${formatMad(Number(p.amountMad || 0) - Number(p.refundedAmountMad || 0))}. Ce remboursement sera audite et reajuste le solde facture.`,
                                confirmLabel: 'Confirmer Remboursement',
                                inputLabel: 'Motif du remboursement',
                                inputPlaceholder: 'Ex: Annulation session / Trop-percu',
                                inputRequired: true,
                                onExecute: async (reason) => {
                                  const res = await apiFetch(
                                    `/finance/payments/${p.id}/refund`,
                                    {
                                      method: 'POST',
                                      body: JSON.stringify({ reason }),
                                    },
                                  );
                                  notifyOk(
                                    `Remboursement enregistre (${formatMad(res.data?.refundedAmountMad ?? p.amountMad)}).`,
                                  );
                                },
                              })
                            }
                            className="rounded-control border border-edge px-2 py-1 text-xs text-rose-700 hover:bg-canvas"
                          >
                            Rembourser
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </ResponsiveTable>

            <PaginationBar
              meta={paymentsQuery.data?.meta}
              page={payPage}
              pageSize={payPageSize}
              onPageChange={setPayPage}
              onPageSizeChange={(s) => {
                setPayPageSize(s);
                setPayPage(1);
              }}
            />
          </DataStateView>
        </div>
      )}

      {/* TAB 5: EXPENSES & OPERATING OUTFLOWS */}
      {tab === 'expenses' && (
        <div
          id="panel-expenses"
          role="tabpanel"
          aria-labelledby="tab-expenses"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-panel border border-edge bg-surface p-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                aria-label="Rechercher une charge"
                value={expSearch}
                onChange={(e) => {
                  setExpSearch(e.target.value);
                  setExpPage(1);
                }}
                placeholder="EXP-, fournisseur, formateur, libelle..."
                className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink w-64"
              />
              <select
                aria-label="Categorie de depense"
                value={expCategory}
                onChange={(e) => {
                  setExpCategory(e.target.value);
                  setExpPage(1);
                }}
                className="rounded-control border border-control bg-canvas px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="">Toutes les categories</option>
                <option value="TRAINER_FEES">Honoraires Formateurs</option>
                <option value="VENUE_CATERING">Salles & Restauration</option>
                <option value="COURSE_MATERIALS">Supports Pedagogiques</option>
                <option value="TRAVEL_LOGISTICS">Deplacements & Logistique</option>
                <option value="MARKETING_ADS">Marketing & Acquisition</option>
                <option value="SOFTWARE_LICENSES">Licences & Cloud</option>
                <option value="OFFICE_OPERATIONS">Exploitation Siege</option>
                <option value="TAXES_FEES">Impots & Taxes</option>
                <option value="OTHER">Autre</option>
              </select>
              <select
                aria-label="Statut depense"
                value={expStatus}
                onChange={(e) => {
                  setExpStatus(e.target.value);
                  setExpPage(1);
                }}
                className="rounded-control border border-control bg-canvas px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="">Tous les statuts</option>
                <option value="PAID">Decaissee (PAID)</option>
                <option value="APPROVED">Approuvee (APPROVED)</option>
                <option value="DRAFT">Brouillon (DRAFT)</option>
                <option value="CANCELLED">Annulee (CANCELLED)</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setExpenseModalOpen(true)}
              className="rounded-control bg-brand px-3 py-1.5 text-xs font-semibold text-brand-ink"
            >
              + Enregistrer une Charge
            </button>
          </div>

          <DataStateView
            loading={expensesQuery.isLoading}
            skeletonRows={4}
            error={expensesQuery.error as Error | null}
            onRetry={() => expensesQuery.refetch()}
            empty={expenses.length === 0}
            emptyTitle="Aucune charge d'exploitation enregistree"
            emptyDescription="Saisissez les honoraires formateurs, frais logistiques de session et charges d'exploitation pour suivre le cash flow net reel."
            emptyActionLabel="+ Nouvelle Charge"
            onEmptyAction={() => setExpenseModalOpen(true)}
          >
            <ResponsiveTable
              caption="Registre des charges et depenses d exploitation"
              headers={[
                'Reference',
                'Date',
                'Categorie',
                'Fournisseur / Intervenant',
                'Libelle & Formation',
                'Montant HT',
                'TVA',
                'Total TTC',
                'Statut',
                'Actions',
              ]}
            >
              {expenses.map((ex: any) => (
                <tr key={ex.id}>
                  <td data-label="Reference" className="px-3 py-2.5 font-mono text-xs font-semibold text-ink">
                    {ex.reference}
                  </td>
                  <td data-label="Date" className="px-3 py-2.5 font-mono text-xs text-muted">
                    {new Date(ex.expenseDate).toLocaleDateString('fr-MA')}
                  </td>
                  <td data-label="Categorie" className="px-3 py-2.5 text-xs text-ink">
                    {expenseCategoryLabel(ex.category)}
                  </td>
                  <td data-label="Fournisseur" className="px-3 py-2.5 text-xs font-medium text-ink">
                    {ex.vendorName}
                  </td>
                  <td data-label="Libelle" className="px-3 py-2.5 text-xs text-muted">
                    <div className="text-ink">{ex.description}</div>
                    {ex.relatedProgramme && (
                      <div className="font-mono text-[11px]">
                        Prog: {ex.relatedProgramme.reference}
                      </div>
                    )}
                  </td>
                  <td data-label="HT" className="px-3 py-2.5 font-mono text-xs text-ink">
                    {formatMad(ex.amountHt)}
                  </td>
                  <td data-label="TVA" className="px-3 py-2.5 font-mono text-xs text-muted">
                    {formatMad(ex.taxAmount)}
                  </td>
                  <td data-label="Total TTC" className="px-3 py-2.5 font-mono text-xs font-semibold text-ink">
                    {formatMad(ex.totalTtc)}
                  </td>
                  <td data-label="Statut" className="px-3 py-2.5">
                    <StatusTag
                      tone={
                        ex.status === 'PAID'
                          ? 'ok'
                          : ex.status === 'CANCELLED'
                            ? 'err'
                            : 'warn'
                      }
                      label={ex.status}
                    />
                  </td>
                  <td data-label="Actions" className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {(ex.status === 'DRAFT' || ex.status === 'APPROVED') && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiFetch(`/finance/expenses/${ex.id}/status`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'PAID' }),
                              });
                              notifyOk(`Charge ${ex.reference} marquee decaissee (PAID).`);
                              refreshFinanceWorkspace();
                            } catch (err) {
                              notifyErr(err);
                            }
                          }}
                          className="rounded-control bg-brand px-2.5 py-1 text-xs font-medium text-brand-ink"
                        >
                          Marquer Payee
                        </button>
                      )}
                      {ex.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          onClick={() =>
                            openConfirm({
                              title: `Annuler la charge ${ex.reference}`,
                              description: `Confirmer l'annulation comptable de la depense ${ex.reference} (${formatMad(ex.totalTtc)}) ?`,
                              confirmLabel: 'Annuler la Charge',
                              onExecute: async () => {
                                await apiFetch(`/finance/expenses/${ex.id}/status`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ status: 'CANCELLED' }),
                                });
                                notifyOk(`Charge ${ex.reference} annulee.`);
                              },
                            })
                          }
                          className="rounded-control border border-edge px-2 py-1 text-xs text-muted hover:text-ink"
                        >
                          Annuler
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </ResponsiveTable>

            <PaginationBar
              meta={expensesQuery.data?.meta}
              page={expPage}
              pageSize={expPageSize}
              onPageChange={setExpPage}
              onPageSizeChange={(s) => {
                setExpPageSize(s);
                setExpPage(1);
              }}
            />
          </DataStateView>
        </div>
      )}

      {/* TAB 6: FINANCIAL ANALYTICS, MOROCCAN TAX RULES & ACTIVITY TIMELINE */}
      {tab === 'analytics' && (
        <div
          id="panel-analytics"
          role="tabpanel"
          aria-labelledby="tab-analytics"
          className="space-y-4"
        >
          <FinancialAnalyticsPanels
            overview={overview}
            taxes={taxes}
            onSelectCustomerFilter={(customerId) => {
              setPayCustomerFilter(customerId);
              setPayVerificationFilter('');
              setPayReconciledFilter('');
              setPayPage(1);
              setTab('payments');
            }}
            onOpenNewTaxModal={() => setTaxModalOpen(true)}
          />
        </div>
      )}

      {/* COMPOSER MODALS */}
      <QuotationComposerModal
        open={quoteModalOpen}
        onClose={() => setQuoteModalOpen(false)}
        customers={customers}
        employees={employees}
        programmes={programmes}
        taxes={taxes}
        busy={createQuoteMutation.isPending}
        onSubmit={(payload) => createQuoteMutation.mutate(payload)}
      />

      <InvoiceComposerModal
        open={invoiceModalOpen}
        onClose={() => setInvoiceModalOpen(false)}
        customers={customers}
        employees={employees}
        programmes={programmes}
        sessions={sessions}
        taxes={taxes}
        busy={createInvoiceMutation.isPending}
        onSubmit={(payload) => createInvoiceMutation.mutate(payload)}
      />

      <PaymentRecordModal
        open={paymentModalOpen}
        onClose={() => {
          setPaymentModalOpen(false);
          setPreselectedInvoice(null);
        }}
        invoices={allOpenInvoices}
        preselectedInvoice={preselectedInvoice}
        busy={recordPaymentMutation.isPending}
        onSubmit={(payload) => recordPaymentMutation.mutate(payload)}
      />

      <ExpenseComposerModal
        open={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        programmes={programmes}
        busy={createExpenseMutation.isPending}
        onSubmit={(payload) => createExpenseMutation.mutate(payload)}
      />

      {/* Configurable Moroccan Tax Rule Modal */}
      <ModalDialog
        open={taxModalOpen}
        onClose={() => setTaxModalOpen(false)}
        title="Configurer un Regime TVA Marocain"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createTaxMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="tx-code" className="text-xs font-medium text-ink">
                Code regime <span aria-hidden="true">*</span>
              </label>
              <input
                id="tx-code"
                required
                value={taxForm.code}
                onChange={(e) => setTaxForm({ ...taxForm, code: e.target.value })}
                placeholder="Ex: TVA_MA_10"
                className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-xs text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="tx-rate" className="text-xs font-medium text-ink">
                Taux TVA (%) <span aria-hidden="true">*</span>
              </label>
              <input
                id="tx-rate"
                type="number"
                min={0}
                max={100}
                step="0.01"
                required
                value={taxForm.ratePercent}
                onChange={(e) => setTaxForm({ ...taxForm, ratePercent: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-xs text-ink"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="tx-name" className="text-xs font-medium text-ink">
              Intitule du regime <span aria-hidden="true">*</span>
            </label>
            <input
              id="tx-name"
              required
              value={taxForm.name}
              onChange={(e) => setTaxForm({ ...taxForm, name: e.target.value })}
              placeholder="Ex: Formation Exoneree Art. 92 CGI"
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="tx-legal" className="text-xs font-medium text-ink">
              Mention legale obligatoire sur PDF
            </label>
            <input
              id="tx-legal"
              value={taxForm.legalMention}
              onChange={(e) => setTaxForm({ ...taxForm, legalMention: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={taxForm.isDefault}
              onChange={(e) => setTaxForm({ ...taxForm, isDefault: e.target.checked })}
            />
            Definir comme regime TVA par defaut
          </label>
          <button
            type="submit"
            disabled={createTaxMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            {createTaxMutation.isPending ? 'Enregistrement...' : 'Enregistrer le Regime TVA'}
          </button>
        </form>
      </ModalDialog>

      {/* Shared Consequential Action Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(confirmState)}
        onClose={() => {
          if (!confirmBusy) {
            setConfirmState(null);
            setConfirmInput('');
          }
        }}
        onConfirm={handleConfirmSubmit}
        title={confirmState?.title || 'Confirmation'}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirmer'}
        inputLabel={confirmState?.inputLabel}
        inputPlaceholder={confirmState?.inputPlaceholder}
        inputValue={confirmInput}
        onInputChange={setConfirmInput}
        inputRequired={confirmState?.inputRequired}
        busy={confirmBusy}
      />
    </div>
  );
}
