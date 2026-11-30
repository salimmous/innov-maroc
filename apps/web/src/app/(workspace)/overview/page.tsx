'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Briefcase,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  GraduationCap,
  Mail,
  MessageSquare,
  SlidersHorizontal,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  ActivityTimeline,
  ApprovalPanel,
  ChartContainer,
  DataStateView,
  DateRangePicker,
  EmptyState,
  EnterpriseDataTable,
  KPIWidget,
  SideDrawer,
  StatusBadge,
  UserAvatar,
  formatMad,
} from '@/components/ui';

type WidgetId =
  | 'revenue_chart'
  | 'acquisition_chart'
  | 'pipeline_overview'
  | 'action_center'
  | 'recent_activity'
  | 'opportunities_table'
  | 'upcoming_sessions'
  | 'team_ai_activity';

interface WidgetPref {
  id: WidgetId;
  label: string;
  visible: boolean;
}

const DEFAULT_WIDGETS: WidgetPref[] = [
  { id: 'revenue_chart', label: 'Evolution du chiffre d affaires', visible: true },
  { id: 'acquisition_chart', label: 'Acquisition leads par source & categorie', visible: true },
  { id: 'pipeline_overview', label: 'Pipeline commercial par etape', visible: true },
  { id: 'action_center', label: 'Centre d actions proactives & SLA', visible: true },
  { id: 'opportunities_table', label: 'Opportunites a forte probabilite', visible: true },
  { id: 'upcoming_sessions', label: 'Sessions de formation & echeances', visible: true },
  { id: 'recent_activity', label: 'Activite client recente', visible: true },
  { id: 'team_ai_activity', label: 'Performance equipe & activite IA', visible: true },
];

const WIDGETS_KEY = 'innov_os_overview_widgets_v1';

export default function CeoCommandCenterPage() {
  const { user, hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canReadDashboard = hasPermission('dashboard:read');
  const canReadComms = hasPermission('communications:read');
  const canReadCrm = hasPermission('crm:read');
  const canReadAi = hasPermission('ai_agents:read');
  const canReadAuto = hasPermission('automations:read');
  const canManageAuto = hasPermission('automations:manage');

  const [dateRange, setDateRange] = useState({ from: '', to: '' });
  const [alertFilter, setAlertFilter] = useState<string>('ALL');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [widgets, setWidgets] = useState<WidgetPref[]>(DEFAULT_WIDGETS);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(WIDGETS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as WidgetPref[];
        if (Array.isArray(parsed) && parsed.length === DEFAULT_WIDGETS.length) {
          setWidgets(parsed);
        }
      }
    } catch {
      // Ignore
    }
  }, []);

  const persistWidgets = (next: WidgetPref[]) => {
    setWidgets(next);
    try {
      window.localStorage.setItem(WIDGETS_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  };

  const toggleWidget = (id: WidgetId) => {
    persistWidgets(
      widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)),
    );
  };

  const moveWidget = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= widgets.length) return;
    const copy = [...widgets];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    persistWidgets(copy);
  };

  const isVisible = (id: WidgetId) =>
    widgets.find((w) => w.id === id)?.visible !== false;

  const dashQuery = useQuery({
    queryKey: ['dashboard', dateRange.from, dateRange.to],
    enabled: Boolean(user && canReadDashboard),
    queryFn: () => {
      const params = new URLSearchParams();
      if (dateRange.from) params.set('from', dateRange.from);
      if (dateRange.to) params.set('to', dateRange.to);
      const qs = params.toString();
      return apiFetch<any>(`/reports/dashboard${qs ? `?${qs}` : ''}`);
    },
  });

  const custOpsQuery = useQuery({
    queryKey: ['customer-operations'],
    enabled: Boolean(user && canReadDashboard && (canReadComms || canReadCrm)),
    queryFn: () => apiFetch<any>('/reports/customer-operations'),
  });

  const aiApprovalsQuery = useQuery({
    queryKey: ['approvals', 'ai'],
    enabled: Boolean(user && canReadAi),
    queryFn: () => apiFetch<any[]>('/ai/executions?status=WAITING_APPROVAL'),
  });

  const autoApprovalsQuery = useQuery({
    queryKey: ['approvals', 'automations'],
    enabled: Boolean(user && canReadAuto),
    queryFn: () => apiFetch<any[]>('/automations/executions'),
  });

  const escalateMutation = useMutation({
    mutationFn: (alert: any) =>
      apiFetch('/reports/intelligent-ops/escalate', {
        method: 'POST',
        body: JSON.stringify({
          title: alert.title,
          description: `${alert.detail}. Action recommandee: ${alert.suggestedAction}`,
          assigneeId: alert.assigneeId || undefined,
          priority: alert.severity === 'critical' ? 'CRITICAL' : 'HIGH',
          leadId: alert.entityType === 'LEAD' ? alert.entityId : undefined,
          invoiceId: alert.entityType === 'INVOICE' ? alert.entityId : undefined,
          trainingSessionId: alert.entityType === 'SESSION' ? alert.entityId : undefined,
          linkUrl: alert.href,
        }),
      }),
    onSuccess: (res) => {
      setFeedback(`Tache d escalade creee : "${res.data.title}".`);
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => {
      setFeedback(`Erreur escalade : ${(err as Error).message}`);
    },
  });

  const completeTaskMutation = useMutation({
    mutationFn: (taskId: string) =>
      apiFetch(`/tasks/${taskId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'COMPLETED' }),
      }),
    onSuccess: () => {
      setFeedback('Tache marquee comme terminee.');
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      setFeedback(`Erreur mise a jour tache : ${(err as Error).message}`);
    },
  });

  const handleApprovalDecision = async (prefixedId: string, approve: boolean) => {
    setBusyApprovalId(prefixedId);
    try {
      if (prefixedId.startsWith('ai:')) {
        const execId = prefixedId.slice(3);
        await apiFetch(`/ai/executions/${execId}/review`, {
          method: 'POST',
          body: JSON.stringify({ approve }),
        });
      } else if (prefixedId.startsWith('auto:')) {
        const execId = prefixedId.slice(5);
        await apiFetch(
          `/automations/executions/${execId}/${approve ? 'approve' : 'reject'}`,
          {
            method: 'POST',
            body: approve
              ? undefined
              : JSON.stringify({ reason: 'Rejete depuis Apercu Executif' }),
          },
        );
      }
      setFeedback(
        approve ? 'Demande approuvee et executee.' : 'Demande rejetee et tracee.',
      );
      queryClient.invalidateQueries({ queryKey: ['approvals'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      setFeedback(`Erreur validation : ${(err as Error).message}`);
    } finally {
      setBusyApprovalId(null);
    }
  };

  const data = dashQuery.data?.data;
  const custOps = custOpsQuery.data?.data;

  const alerts: any[] = data?.actionCenter || [];
  const filteredAlerts = useMemo(() => {
    if (alertFilter === 'ALL') return alerts;
    return alerts.filter((a) => a.category === alertFilter);
  }, [alerts, alertFilter]);

  const revSeries: Array<{
    monthKey: string;
    monthLabel: string;
    invoicedMad: number;
    collectedMad: number;
  }> = data?.performance?.revenueEvolution || [];

  const maxRev = Math.max(
    1,
    ...revSeries.flatMap((r) => [r.invoicedMad || 0, r.collectedMad || 0]),
  );

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'Bonjour';
    if (h < 18) return 'Bon apres-midi';
    return 'Bonsoir';
  })();

  const formattedDate = new Intl.DateTimeFormat('fr-MA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  const handleExportSnapshot = () => {
    if (!data) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      period: dateRange,
      overview: data.overview,
      kpis: data.kpis,
      finance: data.finance,
      actionCenterCount: alerts.length,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `innov-maroc-executive-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pendingApprovals = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      subtitle: string;
      category: string;
      href: string;
      actionable?: boolean;
    }> = [];
    const aiExecs: any[] = aiApprovalsQuery.data?.data || [];
    for (const ex of aiExecs.slice(0, 4)) {
      items.push({
        id: `ai:${ex.id}`,
        title: ex.agent?.name || ex.agentSlug || 'Execution IA en attente',
        subtitle: ex.inputSummary || ex.taskType || 'Validation requise',
        category: 'IA',
        href: '/ai-agents?tab=executions',
        actionable: true,
      });
    }
    const autoExecs: any[] = (autoApprovalsQuery.data?.data || []).filter(
      (ex: any) => ex.status === 'WAITING_APPROVAL',
    );
    for (const ex of autoExecs.slice(0, 4)) {
      items.push({
        id: `auto:${ex.id}`,
        title: ex.workflow?.name || 'Workflow automatise en attente',
        subtitle: ex.triggerEvent || 'Validation humaine requise',
        category: 'Automation',
        href: '/automations',
        actionable: canManageAuto,
      });
    }
    if (items.length === 0) {
      alerts
        .filter((a) => ['AI_GOVERNANCE', 'QUOTATION', 'FINANCE'].includes(a.category))
        .slice(0, 5)
        .forEach((a) =>
          items.push({
            id: a.id,
            title: a.title,
            subtitle: a.detail,
            category: a.category === 'AI_GOVERNANCE' ? 'IA' : a.category === 'FINANCE' ? 'Finance' : 'Devis',
            href: a.href || '/ai-agents?tab=executions',
            actionable: false,
          }),
        );
    }
    return items;
  }, [aiApprovalsQuery.data, autoApprovalsQuery.data, alerts, canManageAuto]);

  const activeOppsCount =
    (data?.performance?.salesPipeline?.stages || []).reduce(
      (sum: number, s: any) =>
        sum + Number(s._count?.opportunities ?? s._count?.leads ?? s.count ?? 0),
      0,
    ) ||
    data?.performance?.salesPipeline?.likelyOpportunities?.length ||
    0;

  const unansweredCount =
    (custOps?.kpis?.unansweredEmails ?? 0) +
    (custOps?.kpis?.unansweredWhatsapp ?? 0);

  return (
    <div className="space-y-6">
      {/* Executive Welcome Header */}
      <header className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 pb-4 border-b border-edge">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted capitalize">{formattedDate}</p>
          <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-tight text-ink leading-tight">
            {greeting}, {user?.firstName || 'Direction'}
          </h1>
          <p className="text-[13.5px] text-muted">
            Synthese operationnelle en temps reel : clients, pipeline commercial, tresorerie verifiee et sessions de formation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DateRangePicker
            from={dateRange.from}
            to={dateRange.to}
            onChange={setDateRange}
          />
          <button
            type="button"
            onClick={() => setCustomizeOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            <span>Personnaliser</span>
          </button>
          <button
            type="button"
            disabled={!data}
            onClick={handleExportSnapshot}
            className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3 py-1.5 text-xs font-medium text-white transition-colors disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Exporter</span>
          </button>
        </div>
      </header>

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-panel border border-status-ok-edge bg-status-ok-bg px-4 py-2.5 text-xs text-status-ok-ink"
        >
          <span className="font-medium">{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline hover:opacity-80 min-h-0"
          >
            Fermer
          </button>
        </div>
      )}

      <DataStateView
        loading={dashQuery.isLoading}
        skeletonRows={6}
        error={dashQuery.error as Error | null}
        onRetry={() => dashQuery.refetch()}
      >
        {data && (
          <div className="space-y-6">
            {/* 6 Focused Executive KPI Cards */}
            <section
              aria-label="Indicateurs cles de direction"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5"
            >
              <KPIWidget
                label="Total Customers"
                value={data.overview?.activeCustomers ?? data.kpis?.activeCustomers ?? 0}
                subtext="Comptes B2B & particuliers"
                icon={<Users className="h-3.5 w-3.5" />}
                href="/crm?tab=customers"
              />
              <KPIWidget
                label="New Leads"
                value={data.overview?.newLeads ?? data.kpis?.totalLeads ?? 0}
                comparison={
                  data.kpis?.newLeadsToday
                    ? `+${data.kpis.newLeadsToday} ajd`
                    : '0 ajd'
                }
                trend={(data.kpis?.newLeadsToday ?? 0) > 0 ? 'up' : 'flat'}
                subtext={`Conversion ${data.kpis?.conversionRatePercent ?? 0}%`}
                icon={<UserPlus className="h-3.5 w-3.5" />}
                href="/crm?tab=leads"
              />
              <KPIWidget
                label="Active Opportunities"
                value={activeOppsCount}
                comparison={`${data.kpis?.conversionRatePercent ?? 0}% conv.`}
                trend={(data.kpis?.conversionRatePercent ?? 0) > 0 ? 'up' : 'flat'}
                subtext="Pipeline B2B actif"
                icon={<Briefcase className="h-3.5 w-3.5" />}
                href="/crm?tab=opportunities"
              />
              {data.finance !== null && (
                <>
                  <KPIWidget
                    label="Revenue (Mensuel)"
                    value={formatMad(data.overview?.monthlyRevenueMad ?? 0)}
                    subtext={`Cumul: ${formatMad(data.overview?.totalRevenueMad ?? 0)}`}
                    tone="success"
                    icon={<TrendingUp className="h-3.5 w-3.5" />}
                    href="/sales?tab=overview"
                  />
                  <KPIWidget
                    label="Outstanding Payments"
                    value={formatMad(data.overview?.outstandingPaymentsMad ?? 0)}
                    comparison={
                      (data.finance?.overdueInvoicesCount ?? 0) > 0
                        ? `${data.finance.overdueInvoicesCount} retard`
                        : 'A jour'
                    }
                    trend={(data.finance?.overdueInvoicesCount ?? 0) > 0 ? 'down' : 'flat'}
                    subtext="Solde factures ouvertes"
                    icon={<CreditCard className="h-3.5 w-3.5" />}
                    href="/sales?tab=invoices"
                  />
                </>
              )}
              <KPIWidget
                label="Training Sessions"
                value={data.kpis?.upcomingTrainingSessions ?? 0}
                subtext={`${data.kpis?.activeParticipants ?? 0} participant(s)`}
                icon={<GraduationCap className="h-3.5 w-3.5" />}
                href="/training?tab=sessions"
              />
            </section>

            {/* Main Balanced 12-Col Layout: Left Analytics + Right Action Queue */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* LEFT 8 COLS: Charts & Pipeline */}
              <div className="xl:col-span-8 space-y-5">
                {isVisible('revenue_chart') && (
                  <ChartContainer
                    title="Chiffre d affaires facture vs encaissements verifies"
                    subtitle="Comparaison mensuelle des montants factures TTC et des reglements reconcilies (MAD)"
                    legend={
                      <div className="flex items-center gap-4 text-xs text-muted">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-sm bg-blue-200 border border-blue-300" />
                          Facture TTC
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-sm bg-brand" />
                          Encaisse verifie
                        </span>
                      </div>
                    }
                    action={
                      <Link
                        href="/sales?tab=analytics"
                        className="text-xs font-medium text-brand hover:underline"
                      >
                        Rapport finance
                      </Link>
                    }
                  >
                    {revSeries.length === 0 ? (
                      <EmptyState
                        title="Aucune serie de revenus sur la periode"
                        description="Creez et encaissez une facture pour visualiser l evolution mensuelle du chiffre d affaires."
                      />
                    ) : (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 items-end pt-2">
                          {revSeries.slice(-6).map((row) => {
                            const invPct = Math.max(
                              6,
                              Math.round(((row.invoicedMad || 0) / maxRev) * 100),
                            );
                            const colPct = Math.max(
                              4,
                              Math.round(((row.collectedMad || 0) / maxRev) * 100),
                            );
                            return (
                              <div
                                key={row.monthKey}
                                className="flex flex-col items-center gap-2 rounded-control border border-edge/70 bg-canvas/50 p-2.5"
                              >
                                <div className="h-28 w-full flex items-end justify-center gap-2">
                                  <div
                                    title={`Facture: ${formatMad(row.invoicedMad)}`}
                                    style={{ height: `${invPct}%` }}
                                    className="w-5 rounded-t bg-blue-200 border border-blue-300/80 transition-all"
                                  />
                                  <div
                                    title={`Encaisse: ${formatMad(row.collectedMad)}`}
                                    style={{ height: `${colPct}%` }}
                                    className="w-5 rounded-t bg-brand transition-all"
                                  />
                                </div>
                                <div className="text-center">
                                  <p className="text-[11px] font-medium text-ink">
                                    {row.monthLabel}
                                  </p>
                                  <p className="text-[10.5px] text-muted tabular-nums">
                                    {Math.round((row.collectedMad || 0) / 1000)}k MAD
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </ChartContainer>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {isVisible('acquisition_chart') && (
                    <ChartContainer
                      title="Acquisition des leads par source"
                      subtitle="Repartition des canaux entrants actifs"
                      action={
                        <Link
                          href="/crm?tab=leads"
                          className="text-xs font-medium text-brand hover:underline"
                        >
                          Voir leads
                        </Link>
                      }
                    >
                      {(data.leadsBySource || []).length === 0 ? (
                        <p className="text-xs text-muted py-4">
                          Aucun lead enregistre sur cette periode.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {(data.leadsBySource || []).slice(0, 6).map((src: any) => {
                            const maxSrc = Math.max(
                              1,
                              ...(data.leadsBySource || []).map((x: any) => x.count || 0),
                            );
                            const pct = Math.round(((src.count || 0) / maxSrc) * 100);
                            return (
                              <div key={src.source} className="space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-medium text-ink truncate">
                                    {src.source}
                                  </span>
                                  <span className="text-muted tabular-nums">
                                    {src.count}
                                  </span>
                                </div>
                                <div className="h-2 rounded-full bg-canvas overflow-hidden">
                                  <div
                                    style={{ width: `${Math.max(6, pct)}%` }}
                                    className="h-full rounded-full bg-brand"
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </ChartContainer>
                  )}

                  {isVisible('pipeline_overview') && (
                    <ChartContainer
                      title="Pipeline commercial par etape"
                      subtitle="Volume et valeur ponderee des opportunites"
                      action={
                        <Link
                          href="/crm?tab=opportunities"
                          className="text-xs font-medium text-brand hover:underline"
                        >
                          Pipeline
                        </Link>
                      }
                    >
                      {(data.performance?.salesPipeline?.stages || []).length === 0 ? (
                        <p className="text-xs text-muted py-4">
                          Aucune opportunite ouverte dans le pipeline.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {(data.performance?.salesPipeline?.stages || [])
                            .slice(0, 6)
                            .map((st: any) => (
                              <div
                                key={st.stageName || st.name}
                                className="flex items-center justify-between gap-2 rounded-control border border-edge/80 bg-canvas/50 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium text-ink truncate">
                                    {st.stageName || st.name}
                                  </p>
                                  <p className="text-[11px] text-muted tabular-nums">
                                    {st._count?.opportunities ?? st.count ?? 0} opportunite(s) |{' '}
                                    {st._count?.leads ?? 0} lead(s)
                                  </p>
                                </div>
                                <span className="font-semibold text-ink tabular-nums shrink-0">
                                  {(st.totalAmountMad ?? st.valueMad) != null
                                    ? formatMad(st.totalAmountMad ?? st.valueMad)
                                    : `${st.probability ?? 0}%`}
                                </span>
                              </div>
                            ))}
                        </div>
                      )}
                    </ChartContainer>
                  )}
                </div>
              </div>

              {/* RIGHT 4 COLS: Priority Operational Queue */}
              <div className="xl:col-span-4 space-y-5">
                {/* Priority Tasks */}
                <section className="rounded-panel border border-edge bg-surface p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-edge">
                    <h2 className="text-[14.5px] font-semibold text-ink">
                      Taches prioritaires
                    </h2>
                    <Link
                      href="/tasks?view=list"
                      className="text-xs font-medium text-brand hover:underline"
                    >
                      Toutes
                    </Link>
                  </div>
                  {(data.attentionTasks || []).length === 0 ? (
                    <p className="text-xs text-muted py-2">
                      Aucune tache en retard ou critique a traiter.
                    </p>
                  ) : (
                    <ul className="space-y-2 m-0 p-0 list-none">
                      {(data.attentionTasks || []).slice(0, 5).map((task: any) => (
                        <li
                          key={task.id}
                          className="rounded-control border border-edge bg-canvas/50 p-2.5 flex items-start justify-between gap-2.5"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-medium text-ink truncate">
                              {task.title}
                            </p>
                            <p className="text-[11px] text-muted inline-flex items-center gap-1 tabular-nums">
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              {task.dueAt
                                ? new Date(task.dueAt).toLocaleDateString('fr-MA')
                                : 'Sans echeance'}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={completeTaskMutation.isPending}
                            onClick={() => completeTaskMutation.mutate(task.id)}
                            aria-label={`Marquer ${task.title} comme terminee`}
                            className="inline-flex h-7 w-7 min-h-0 items-center justify-center rounded-control border border-edge bg-surface text-muted hover:border-status-ok hover:text-status-ok transition-colors shrink-0"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Unanswered Messages & Overdue Follow-ups */}
                <section className="rounded-panel border border-edge bg-surface p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-edge">
                    <h2 className="text-[14.5px] font-semibold text-ink">
                      Messages & Relances
                    </h2>
                    <StatusBadge
                      tone={
                        unansweredCount + (custOps?.kpis?.overdueFollowUps ?? 0) > 0
                          ? 'warning'
                          : 'success'
                      }
                      label={
                        unansweredCount + (custOps?.kpis?.overdueFollowUps ?? 0) > 0
                          ? 'Attention'
                          : 'Sous controle'
                      }
                    />
                  </div>
                  <div className="space-y-2 text-xs">
                    <Link
                      href="/communications?channel=outlook"
                      className="flex items-center justify-between rounded-control border border-edge bg-canvas/50 px-3 py-2.5 hover:bg-canvas transition-colors"
                    >
                      <span className="inline-flex items-center gap-2 font-medium text-ink">
                        <Mail className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                        Emails sans reponse
                      </span>
                      <span className="font-semibold text-ink tabular-nums">
                        {custOps?.kpis?.unansweredEmails ?? 0}
                      </span>
                    </Link>
                    <Link
                      href="/communications?channel=whatsapp"
                      className="flex items-center justify-between rounded-control border border-edge bg-canvas/50 px-3 py-2.5 hover:bg-canvas transition-colors"
                    >
                      <span className="inline-flex items-center gap-2 font-medium text-ink">
                        <MessageSquare className="h-3.5 w-3.5 text-status-ok" aria-hidden="true" />
                        WhatsApp en attente
                      </span>
                      <span className="font-semibold text-ink tabular-nums">
                        {custOps?.kpis?.unansweredWhatsapp ?? 0}
                      </span>
                    </Link>
                    <Link
                      href="/lifecycle?tab=followups"
                      className="flex items-center justify-between rounded-control border border-edge bg-canvas/50 px-3 py-2.5 hover:bg-canvas transition-colors"
                    >
                      <span className="inline-flex items-center gap-2 font-medium text-ink">
                        <AlertCircle className="h-3.5 w-3.5 text-status-warn" aria-hidden="true" />
                        Relances echues
                      </span>
                      <span className="font-semibold text-ink tabular-nums">
                        {custOps?.kpis?.overdueFollowUps ?? 0}
                      </span>
                    </Link>
                    <Link
                      href="/lifecycle?tab=appointments"
                      className="flex items-center justify-between rounded-control border border-edge bg-canvas/50 px-3 py-2.5 hover:bg-canvas transition-colors"
                    >
                      <span className="inline-flex items-center gap-2 font-medium text-ink">
                        <Calendar className="h-3.5 w-3.5 text-status-info" aria-hidden="true" />
                        RDV a confirmer
                      </span>
                      <span className="font-semibold text-ink tabular-nums">
                        {custOps?.kpis?.pendingAppointments ?? 0}
                      </span>
                    </Link>
                  </div>
                </section>

                {/* Pending Approvals */}
                <ApprovalPanel
                  title="Approbations en attente"
                  items={pendingApprovals}
                  busyId={busyApprovalId}
                  onApprove={
                    pendingApprovals.some((p) => p.actionable)
                      ? (id) => {
                          if (id.startsWith('ai:') || id.startsWith('auto:')) {
                            handleApprovalDecision(id, true);
                          }
                        }
                      : undefined
                  }
                  onReject={
                    pendingApprovals.some((p) => p.actionable)
                      ? (id) => {
                          if (id.startsWith('ai:') || id.startsWith('auto:')) {
                            handleApprovalDecision(id, false);
                          }
                        }
                      : undefined
                  }
                  emptyText="Aucune approbation IA, devis ou facture en attente."
                />
              </div>
            </div>

            {/* BOTTOM CONFIGURABLE WIDGETS */}
            <div className="space-y-5">
              {widgets
                .filter(
                  (w) =>
                    w.visible &&
                    [
                      'action_center',
                      'opportunities_table',
                      'upcoming_sessions',
                      'recent_activity',
                      'team_ai_activity',
                    ].includes(w.id),
                )
                .map((w) => {
                  if (w.id === 'action_center') {
                    return (
                      <section
                        key={w.id}
                        id="executive-action-center"
                        className="rounded-panel border border-edge bg-surface p-5 space-y-4"
                      >
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                          <div>
                            <h2 className="text-[16px] font-semibold text-ink">
                              Centre d actions proactives & Prevention des pertes
                            </h2>
                            <p className="text-xs text-muted mt-0.5">
                              Situations detectees automatiquement necessitant une intervention ou une escalade.
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {[
                              ['ALL', 'Toutes'],
                              ['COMMUNICATION', 'Messages'],
                              ['CRM_SLA', 'SLA Leads'],
                              ['FINANCE', 'Finance'],
                              ['TRAINING', 'Formations'],
                              ['AI_GOVERNANCE', 'IA'],
                            ].map(([code, label]) => (
                              <button
                                key={code}
                                type="button"
                                onClick={() => setAlertFilter(code)}
                                className={`rounded-control px-2.5 py-1 min-h-0 text-xs font-medium transition-colors ${
                                  alertFilter === code
                                    ? 'bg-brand text-white'
                                    : 'border border-edge bg-canvas text-muted hover:text-ink'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {filteredAlerts.length === 0 ? (
                          <div className="rounded-control border border-edge bg-canvas/60 px-4 py-4 flex items-center justify-between gap-3">
                            <p className="text-xs text-muted">
                              Aucune alerte active sur ce filtre. Les SLA clients, factures et sessions sont nominaux.
                            </p>
                            <StatusBadge tone="success" label="Nominal" />
                          </div>
                        ) : (
                          <EnterpriseDataTable
                            caption="Alertes operationnelles proactives"
                            rows={filteredAlerts.slice(0, 10)}
                            columns={[
                              {
                                key: 'severity',
                                header: 'Priorite',
                                render: (a) => (
                                  <StatusBadge
                                    tone={
                                      a.severity === 'critical'
                                        ? 'danger'
                                        : a.severity === 'warning'
                                          ? 'warning'
                                          : 'info'
                                    }
                                    label={
                                      a.severity === 'critical'
                                        ? 'Critique'
                                        : a.severity === 'warning'
                                          ? 'Vigilance'
                                          : 'Suivi'
                                    }
                                  />
                                ),
                              },
                              {
                                key: 'title',
                                header: 'Situation',
                                sortable: true,
                                render: (a) => (
                                  <div>
                                    <p className="font-medium text-ink">{a.title}</p>
                                    <p className="text-xs text-muted">{a.detail}</p>
                                  </div>
                                ),
                              },
                              {
                                key: 'ownerName',
                                header: 'Responsable',
                                render: (a) => (
                                  <span className="text-xs text-muted">
                                    {a.ownerName || 'Direction'}
                                  </span>
                                ),
                              },
                              {
                                key: 'suggestedAction',
                                header: 'Action recommandee',
                                render: (a) => (
                                  <span className="text-xs text-ink">
                                    {a.suggestedAction}
                                  </span>
                                ),
                              },
                              {
                                key: 'actions',
                                header: 'Intervention',
                                hideable: false,
                                render: (a) => (
                                  <div className="flex items-center gap-1.5">
                                    <Link
                                      href={a.href}
                                      className="rounded-control bg-brand hover:bg-brand-hover px-2.5 py-1 min-h-0 text-xs font-medium text-white"
                                    >
                                      Ouvrir
                                    </Link>
                                    <button
                                      type="button"
                                      disabled={escalateMutation.isPending}
                                      onClick={() => escalateMutation.mutate(a)}
                                      className="rounded-control border border-control bg-surface hover:bg-canvas px-2.5 py-1 min-h-0 text-xs font-medium text-ink"
                                    >
                                      Escalader
                                    </button>
                                  </div>
                                ),
                              },
                            ]}
                          />
                        )}
                      </section>
                    );
                  }

                  if (w.id === 'opportunities_table') {
                    const opps: any[] =
                      data.performance?.salesPipeline?.likelyOpportunities || [];
                    return (
                      <section
                        key={w.id}
                        className="rounded-panel border border-edge bg-surface p-5 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h2 className="text-[16px] font-semibold text-ink">
                              Dernieres opportunites commerciales
                            </h2>
                            <p className="text-xs text-muted">
                              Dossiers a forte probabilite de conversion en cours
                            </p>
                          </div>
                          <Link
                            href="/crm?tab=opportunities"
                            className="text-xs font-medium text-brand hover:underline"
                          >
                            Voir tout le pipeline
                          </Link>
                        </div>
                        {opps.length === 0 ? (
                          <EmptyState
                            title="Aucune opportunite ouverte"
                            description="Convertissez un prospect qualifie depuis le CRM pour alimenter le pipeline."
                          />
                        ) : (
                          <EnterpriseDataTable
                            caption="Opportunites commerciales recentes"
                            rows={opps}
                            columns={[
                              {
                                key: 'title',
                                header: 'Opportunite',
                                sortable: true,
                                render: (o) => (
                                  <span className="font-medium text-ink">{o.title}</span>
                                ),
                              },
                              {
                                key: 'customerName',
                                header: 'Client',
                                render: (o) => (
                                  <span className="text-muted">
                                    {o.customerName || o.customer?.displayName || '-'}
                                  </span>
                                ),
                              },
                              {
                                key: 'stageName',
                                header: 'Etape',
                                render: (o) => (
                                  <StatusBadge
                                    tone="brand"
                                    label={o.stageName || o.stage?.name || 'En cours'}
                                  />
                                ),
                              },
                              {
                                key: 'amountMad',
                                header: 'Montant',
                                sortable: true,
                                sortType: 'number',
                                render: (o) => (
                                  <span className="font-medium tabular-nums">
                                    {formatMad(o.amountMad)}
                                  </span>
                                ),
                              },
                              {
                                key: 'probability',
                                header: 'Probabilite',
                                sortable: true,
                                sortType: 'number',
                                render: (o) => (
                                  <span className="tabular-nums text-muted">
                                    {o.probability ?? 0}%
                                  </span>
                                ),
                              },
                            ]}
                          />
                        )}
                      </section>
                    );
                  }

                  if (w.id === 'upcoming_sessions') {
                    const events = data.upcomingEvents || [];
                    return (
                      <section
                        key={w.id}
                        className="rounded-panel border border-edge bg-surface p-5 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h2 className="text-[16px] font-semibold text-ink">
                              Sessions de formation & Echeances a venir
                            </h2>
                            <p className="text-xs text-muted">
                              Prochaines sessions planifiees et rendez-vous clients
                            </p>
                          </div>
                          <Link
                            href="/training?tab=sessions"
                            className="text-xs font-medium text-brand hover:underline"
                          >
                            Calendrier formation
                          </Link>
                        </div>
                        {events.length === 0 ? (
                          <p className="text-xs text-muted py-2">
                            Aucune session ou echeance planifiee prochainement.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            {events.slice(0, 6).map((ev: any, idx: number) => (
                              <Link
                                key={ev.id || idx}
                                href={ev.href || '/training?tab=sessions'}
                                className="rounded-control border border-edge bg-canvas/50 hover:bg-canvas p-3.5 space-y-1.5 transition-colors"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <StatusBadge
                                    tone="info"
                                    label={ev.labelType || ev.eventType || ev.type || 'Session'}
                                    dot={false}
                                  />
                                  <span className="text-[11px] text-muted tabular-nums">
                                    {ev.date
                                      ? new Date(ev.date).toLocaleDateString('fr-MA')
                                      : '-'}
                                  </span>
                                </div>
                                <p className="text-[13px] font-medium text-ink truncate">
                                  {ev.title}
                                </p>
                                {ev.subtitle && (
                                  <p className="text-xs text-muted truncate">
                                    {ev.subtitle}
                                  </p>
                                )}
                              </Link>
                            ))}
                          </div>
                        )}
                      </section>
                    );
                  }

                  if (w.id === 'recent_activity') {
                    const activities = (data.recentActivities || []).map(
                      (act: any, idx: number) => ({
                        id: act.id || `act-${idx}`,
                        title: act.summary || act.title || act.type || 'Activite CRM',
                        description: act.details || act.description,
                        category: act.type,
                        tone: 'neutral' as const,
                        actor:
                          act.employeeName ||
                          act.actorName ||
                          (act.actorUser
                            ? `${act.actorUser.firstName || ''} ${act.actorUser.lastName || ''}`.trim()
                            : undefined),
                        timestamp: act.occurredAt || act.createdAt
                          ? new Date(act.occurredAt || act.createdAt).toLocaleString('fr-MA', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '',
                      }),
                    );
                    return (
                      <section
                        key={w.id}
                        className="rounded-panel border border-edge bg-surface p-5 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-[16px] font-semibold text-ink">
                            Activite client recente
                          </h2>
                          <span className="text-xs text-muted tabular-nums">
                            {activities.length} evenement(s)
                          </span>
                        </div>
                        <ActivityTimeline items={activities.slice(0, 6)} />
                      </section>
                    );
                  }

                  if (w.id === 'team_ai_activity') {
                    const emps = data.performance?.employeePerformance || [];
                    return (
                      <section
                        key={w.id}
                        className="rounded-panel border border-edge bg-surface p-5 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h2 className="text-[16px] font-semibold text-ink">
                              Activite collaborateurs & Automatisation IA
                            </h2>
                            <p className="text-xs text-muted">
                              Charge d equipe et suivi des agents autonomes
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <Link
                              href="/team?tab=employees"
                              className="text-xs font-medium text-brand hover:underline"
                            >
                              Equipe
                            </Link>
                            <Link
                              href="/ai-agents?tab=executions"
                              className="text-xs font-medium text-brand hover:underline"
                            >
                              Agents IA
                            </Link>
                          </div>
                        </div>
                        {emps.length === 0 ? (
                          <p className="text-xs text-muted py-2">
                            Aucune statistique de charge collaborateur disponible.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            {emps.slice(0, 6).map((emp: any) => (
                              <div
                                key={emp.id || emp.employeeId || emp.name}
                                className="rounded-control border border-edge bg-canvas/50 p-3 flex items-center justify-between gap-3"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <UserAvatar name={emp.name || 'Equipe'} size="sm" />
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-ink truncate">
                                      {emp.name}
                                    </p>
                                    <p className="text-[11px] text-muted truncate">
                                      {emp.department || emp.jobPosition || emp.roleCode || emp.role || 'Collaborateur'}
                                    </p>
                                  </div>
                                </div>
                                <div className="text-right text-[11px] tabular-nums shrink-0">
                                  <p className="font-semibold text-ink">
                                    {emp.openTasks ?? emp.activeTasks ?? 0} tache(s)
                                  </p>
                                  <p className="text-muted">
                                    {emp.assignedLeads ?? emp.leadsHandled ?? emp.leadsCount ?? 0} lead(s)
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    );
                  }

                  return null;
                })}
            </div>
          </div>
        )}
      </DataStateView>

      {/* Widget Customization & Reordering SideDrawer */}
      <SideDrawer
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        title="Personnaliser le tableau de bord"
        subtitle="Activez, masquez ou reordonnez vos widgets executifs"
        footer={
          <>
            <button
              type="button"
              onClick={() => persistWidgets(DEFAULT_WIDGETS)}
              className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-canvas"
            >
              Reinitialiser
            </button>
            <button
              type="button"
              onClick={() => setCustomizeOpen(false)}
              className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white"
            >
              Enregistrer
            </button>
          </>
        }
      >
        <ul className="space-y-2 m-0 p-0 list-none">
          {widgets.map((widget, idx) => (
            <li
              key={widget.id}
              className="rounded-control border border-edge bg-canvas/50 px-3 py-2.5 flex items-center justify-between gap-2"
            >
              <label className="flex items-center gap-2.5 text-xs font-medium text-ink cursor-pointer min-w-0">
                <input
                  type="checkbox"
                  checked={widget.visible}
                  onChange={() => toggleWidget(widget.id)}
                />
                <span className="truncate">{widget.label}</span>
              </label>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={idx === 0}
                  aria-label={`Monter ${widget.label}`}
                  onClick={() => moveWidget(idx, -1)}
                  className="inline-flex h-7 w-7 min-h-0 items-center justify-center rounded border border-edge bg-surface text-muted hover:text-ink disabled:opacity-35"
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={idx === widgets.length - 1}
                  aria-label={`Descendre ${widget.label}`}
                  onClick={() => moveWidget(idx, 1)}
                  className="inline-flex h-7 w-7 min-h-0 items-center justify-center rounded border border-edge bg-surface text-muted hover:text-ink disabled:opacity-35"
                >
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </SideDrawer>
    </div>
  );
}
