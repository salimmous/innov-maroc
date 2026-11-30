'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Eye,
  GitBranch,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import {
  DataStateView,
  EnterpriseDataTable,
  KpiMetricCard,
  ModalDialog,
  PageHeader,
  StatusTag,
} from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/overlays';

const ALL_TRIGGERS = [
  'NEW_LEAD',
  'NEW_WEBSITE_LEAD',
  'INCOMING_EMAIL',
  'INCOMING_WHATSAPP',
  'NEW_FACEBOOK_LEAD',
  'APPOINTMENT_REQUEST',
  'APPOINTMENT_CONFIRMED',
  'CUSTOMER_REPLY',
  'QUOTATION_SENT',
  'PAYMENT_RECEIVED',
  'INVOICE_OVERDUE',
  'TRAINING_APPROACHING',
  'REGISTRATION_CONFIRMED',
  'TRAINING_COMPLETED',
  'CUSTOMER_INACTIVE',
  'SUPPORT_TICKET_CREATED',
  'CONTRACT_EXPIRING',
];

const ALL_ACTIONS = [
  'CLASSIFY_LEAD_AI',
  'CALCULATE_PRIORITY',
  'ASSIGN_OWNER',
  'NOTIFY_OWNER',
  'NOTIFY_MANAGER',
  'PREPARE_AI_EMAIL_DRAFT',
  'CREATE_FOLLOW_UP_TASK',
  'CREATE_CONTACT',
  'UPDATE_CUSTOMER',
  'CHANGE_PIPELINE_STAGE',
  'SEND_APPROVED_MESSAGE',
  'CREATE_APPOINTMENT_REQUEST',
  'CREATE_QUOTATION_DRAFT',
  'ADD_MARKETING_SEGMENT',
  'DELAY',
  'ESCALATE',
];

const APPROVAL_ROLES = [
  { code: '', label: 'Tout administrateur automations' },
  { code: 'SUPER_ADMIN', label: 'SUPER_ADMIN' },
  { code: 'COMPANY_OWNER', label: 'COMPANY_OWNER (Direction)' },
  { code: 'ADMINISTRATOR', label: 'ADMINISTRATOR' },
  { code: 'MANAGER', label: 'MANAGER' },
  { code: 'FINANCE', label: 'FINANCE' },
  { code: 'COMMERCIAL', label: 'COMMERCIAL' },
  { code: 'TRAINING_MANAGER', label: 'TRAINING_MANAGER' },
];

type ConditionDraft = { field: string; operator: string; value: string };
type ActionDraft = {
  type: string;
  title?: string;
  dueInHours?: number;
  delayMinutes?: number;
  stageCode?: string;
  segmentName?: string;
};
type BranchDraft = {
  name: string;
  conditionLogic: 'AND' | 'OR';
  conditions: ConditionDraft[];
  actions: ActionDraft[];
};

type WorkflowDraft = {
  id: string | null;
  name: string;
  description: string;
  triggerType: string;
  conditionLogic: 'AND' | 'OR';
  conditions: ConditionDraft[];
  actions: ActionDraft[];
  branches: BranchDraft[];
  requiresApproval: boolean;
  approvalRoleCode: string;
  isTestMode: boolean;
  maxRetries: number;
};

const EMPTY_WORKFLOW_DRAFT: WorkflowDraft = {
  id: null,
  name: '',
  description: '',
  triggerType: 'NEW_WEBSITE_LEAD',
  conditionLogic: 'AND',
  conditions: [{ field: 'email', operator: 'exists', value: '' }],
  actions: [
    { type: 'CLASSIFY_LEAD_AI' },
    { type: 'CREATE_FOLLOW_UP_TASK', title: 'Relance lead entrant', dueInHours: 24 },
  ],
  branches: [],
  requiresApproval: false,
  approvalRoleCode: '',
  isTestMode: false,
  maxRetries: 3,
};

function sanitizeConditions(conditions: ConditionDraft[]) {
  return conditions
    .filter((c) => c.field.trim().length > 0)
    .map((c) => ({
      field: c.field.trim(),
      operator: c.operator,
      ...(c.operator !== 'exists'
        ? {
            value:
              c.operator === 'gt' || c.operator === 'lt'
                ? Number(c.value)
                : c.value === 'true'
                  ? true
                  : c.value === 'false'
                    ? false
                    : c.value,
          }
        : {}),
    }));
}

function sanitizeActions(actions: ActionDraft[]) {
  return actions.map((a) => ({
    type: a.type,
    ...(a.title ? { title: a.title } : {}),
    ...(a.dueInHours ? { dueInHours: Number(a.dueInHours) } : {}),
    ...(a.type === 'DELAY' ? { delayMinutes: Number(a.delayMinutes || 15) } : {}),
    ...(a.type === 'CHANGE_PIPELINE_STAGE' && a.stageCode ? { stageCode: a.stageCode } : {}),
    ...(a.type === 'ADD_MARKETING_SEGMENT' && a.segmentName ? { segmentName: a.segmentName } : {}),
  }));
}

export default function AutomationsBuilderPage() {
  const queryClient = useQueryClient();
  const [builderOpen, setBuilderOpen] = useState(false);
  const [wfForm, setWfForm] = useState<WorkflowDraft>(EMPTY_WORKFLOW_DRAFT);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [dryRunResult, setDryRunResult] = useState<any | null>(null);
  const [selectedExecution, setSelectedExecution] = useState<any | null>(null);
  const [confirmCancelExec, setConfirmCancelExec] = useState<{
    id: string;
    workflowName: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const workflowsQuery = useQuery({
    queryKey: ['automation-workflows'],
    queryFn: () => apiFetch<any[]>('/automations/workflows'),
  });

  const executionsQuery = useQuery({
    queryKey: ['automation-executions'],
    queryFn: () => apiFetch<any[]>('/automations/executions'),
  });

  const metricsQuery = useQuery({
    queryKey: ['automation-metrics'],
    queryFn: () => apiFetch<any>('/automations/metrics'),
  });

  const refreshAutomations = () => {
    queryClient.invalidateQueries({ queryKey: ['automation-workflows'] });
    queryClient.invalidateQueries({ queryKey: ['automation-executions'] });
    queryClient.invalidateQueries({ queryKey: ['automation-metrics'] });
  };

  const buildPayloadFromDraft = (draft: WorkflowDraft) => ({
    name: draft.name,
    description: draft.description,
    triggerType: draft.triggerType,
    requiresApproval: draft.requiresApproval,
    approvalRoleCode: draft.approvalRoleCode || undefined,
    isTestMode: draft.isTestMode,
    maxRetries: Number(draft.maxRetries || 3),
    escalationConfig: { conditionLogic: draft.conditionLogic },
    conditions: sanitizeConditions(draft.conditions),
    actions: sanitizeActions(draft.actions),
    branches: draft.branches.map((b) => ({
      name: b.name || 'Branche conditionnelle',
      conditionLogic: b.conditionLogic,
      conditions: sanitizeConditions(b.conditions),
      actions: sanitizeActions(b.actions),
    })),
  });

  const validateWorkflowMutation = useMutation({
    mutationFn: (draft: WorkflowDraft) =>
      apiFetch<{ valid: boolean; errors: string[] }>('/automations/workflows/validate', {
        method: 'POST',
        body: JSON.stringify(buildPayloadFromDraft(draft)),
      }),
    onSuccess: (res) => {
      setValidationErrors(res.data.errors || []);
      if (res.data.valid) {
        setFeedback('Definition du workflow validee : prete pour execution native.');
      }
    },
    onError: (err) => setValidationErrors([(err as Error).message]),
  });

  const saveWorkflowMutation = useMutation({
    mutationFn: async () => {
      const payload = buildPayloadFromDraft(wfForm);
      const val = await apiFetch<{ valid: boolean; errors: string[] }>(
        '/automations/workflows/validate',
        { method: 'POST', body: JSON.stringify(payload) },
      );
      if (!val.data.valid) {
        setValidationErrors(val.data.errors || ['Configuration invalide']);
        throw new Error((val.data.errors || ['Configuration invalide']).join(' '));
      }
      if (wfForm.id) {
        return apiFetch(`/automations/workflows/${wfForm.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/automations/workflows', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      setBuilderOpen(false);
      setValidationErrors([]);
      setFeedback(wfForm.id ? 'Workflow mis a jour (version incrementee).' : 'Workflow cree et active.');
      refreshAutomations();
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/automations/workflows/${id}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: refreshAutomations,
    onError: (err) => setFeedback((err as Error).message),
  });

  const dryRunMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/automations/workflows/${id}/test`, {
        method: 'POST',
        body: JSON.stringify({
          email: 'direction@entreprise.ma',
          fromEmail: 'direction@entreprise.ma',
          isDuplicate: false,
          balanceDueMad: 15000,
          amountMad: 65000,
        }),
      }),
    onSuccess: (res: any) => setDryRunResult(res.data),
    onError: (err) => setFeedback((err as Error).message),
  });

  const approveExecMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/automations/executions/${id}/approve`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback('Execution approuvee et poursuivie.');
      refreshAutomations();
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const rejectExecMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      apiFetch(`/automations/executions/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({
          reason: reason || 'Rejete depuis console Automations',
        }),
      }),
    onSuccess: () => {
      setFeedback('Execution rejetee et verrouillee.');
      refreshAutomations();
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const pauseExecMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/automations/executions/${id}/pause`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback('Execution mise en pause.');
      refreshAutomations();
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const resumeExecMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/automations/executions/${id}/resume`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback('Execution reprise depuis la derniere etape.');
      refreshAutomations();
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const replayExecMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/automations/executions/${id}/replay`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback('Execution rejouee depuis la file Dead-Letter.');
      refreshAutomations();
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const cancelExecMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/automations/executions/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback('Execution annulee.');
      refreshAutomations();
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const openCreateModal = () => {
    setWfForm(EMPTY_WORKFLOW_DRAFT);
    setValidationErrors([]);
    setBuilderOpen(true);
  };

  const openEditModal = (wf: any) => {
    const conds = Array.isArray(wf.conditionsJson) ? wf.conditionsJson : [];
    const acts = Array.isArray(wf.actionsJson) ? wf.actionsJson : [];
    const brs = Array.isArray(wf.branchesJson) ? wf.branchesJson : [];
    const logic =
      wf.escalationConfigJson?.conditionLogic === 'OR' ? ('OR' as const) : ('AND' as const);

    setWfForm({
      id: wf.id,
      name: wf.name || '',
      description: wf.description || '',
      triggerType: wf.triggerType || 'NEW_WEBSITE_LEAD',
      conditionLogic: logic,
      conditions:
        conds.length > 0
          ? conds.map((c: any) => ({
              field: String(c.field || ''),
              operator: String(c.operator || 'exists'),
              value: c.value !== undefined ? String(c.value) : '',
            }))
          : [],
      actions: acts.map((a: any) => ({
        type: String(a.type || 'NOTIFY_OWNER'),
        title: a.title ? String(a.title) : '',
        dueInHours: a.dueInHours ? Number(a.dueInHours) : undefined,
        delayMinutes: a.delayMinutes ? Number(a.delayMinutes) : undefined,
        stageCode: a.stageCode ? String(a.stageCode) : '',
        segmentName: a.segmentName ? String(a.segmentName) : '',
      })),
      branches: brs.map((b: any) => ({
        name: String(b.name || 'Branche'),
        conditionLogic: b.conditionLogic === 'OR' ? 'OR' : 'AND',
        conditions: Array.isArray(b.conditions)
          ? b.conditions.map((c: any) => ({
              field: String(c.field || ''),
              operator: String(c.operator || 'exists'),
              value: c.value !== undefined ? String(c.value) : '',
            }))
          : [],
        actions: Array.isArray(b.actions)
          ? b.actions.map((a: any) => ({
              type: String(a.type || 'NOTIFY_OWNER'),
              title: a.title ? String(a.title) : '',
              delayMinutes: a.delayMinutes ? Number(a.delayMinutes) : undefined,
            }))
          : [],
      })),
      requiresApproval: Boolean(wf.requiresApproval),
      approvalRoleCode: wf.approvalRoleCode || '',
      isTestMode: Boolean(wf.isTestMode),
      maxRetries: Number(wf.maxRetries || 3),
    });
    setValidationErrors([]);
    setBuilderOpen(true);
  };

  const moveAction = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= wfForm.actions.length) return;
    const next = [...wfForm.actions];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setWfForm({ ...wfForm, actions: next });
  };

  const workflows = workflowsQuery.data?.data || [];
  const executions = executionsQuery.data?.data || [];
  const metrics = metricsQuery.data?.data;
  const waitingCount =
    metrics?.executionsByStatus?.WAITING_APPROVAL ??
    executions.filter((e: any) => e.status === 'WAITING_APPROVAL').length;
  const pausedDelayCount =
    metrics?.executionsByStatus?.PENDING ??
    executions.filter((e: any) => e.status === 'PENDING').length;
  const dlqCount =
    metrics?.deadLetterCount ??
    executions.filter((e: any) => e.status === 'DEAD_LETTER').length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Automation Studio (Native Workflow Engine)"
        description="Editeur de workflows natifs INNOV MAROC : Trigger -> Conditions AND/OR -> Branches -> Delais durables -> Validation RBAC -> Monitoring."
        actions={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Construire un Workflow</span>
          </button>
        }
      />

      {feedback && (
        <div
          role="status"
          className="rounded-panel border border-edge bg-surface px-4 py-2.5 text-xs font-medium text-ink flex items-center justify-between"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-muted underline ml-3 min-h-0"
          >
            Fermer
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiMetricCard
          label="Workflows Actifs"
          value={metrics?.workflows?.active ?? workflows.filter((w: any) => w.isActive).length}
          subtext={`Sur ${metrics?.workflows?.total ?? workflows.length} regles versionnees`}
        />
        <KpiMetricCard
          label="Executions Tracees"
          value={metrics?.totalExecutions ?? executions.length}
          subtext={`Taux echec : ${metrics?.failureRatePercent ?? 0}%`}
        />
        <KpiMetricCard
          label="Attente Accord / Pause"
          value={`${waitingCount} / ${pausedDelayCount}`}
          subtext="Approvals / Delais en file"
          tone={waitingCount > 0 ? 'warn' : 'ok'}
        />
        <KpiMetricCard
          label="Dead-Letter Queue"
          value={dlqCount}
          subtext={`Backlog events : ${metrics?.backlogEvents ?? 0}`}
          tone={dlqCount > 0 ? 'err' : 'ok'}
        />
      </div>

      {dryRunResult && (
        <section
          role="status"
          className="rounded-panel border border-edge bg-surface p-4 text-xs space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-ink">
              Simulation Dry-Run : {dryRunResult.workflowName} (v{dryRunResult.version}) [Logique{' '}
              {dryRunResult.conditionLogic || 'AND'}]
            </span>
            <button
              type="button"
              onClick={() => setDryRunResult(null)}
              className="text-muted underline min-h-0"
            >
              Fermer
            </button>
          </div>
          <div className="text-muted">
            Conditions verifiees :{' '}
            <strong>{dryRunResult.conditionsMatched ? 'OUI' : 'NON'}</strong> | Branches
            correspondantes :{' '}
            <strong>{(dryRunResult.matchedBranches || []).join(', ') || 'Aucune'}</strong> | Plan :{' '}
            {(dryRunResult.simulatedPlan || [])
              .map((s: any) => `${s.step}. ${s.actionType}`)
              .join(' -> ') || 'Aucune action'}
          </div>
        </section>
      )}

      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-ink">Workflows Visuels Configurés</h2>
        <DataStateView
          loading={workflowsQuery.isLoading}
          error={workflowsQuery.error as Error | null}
          empty={workflows.length === 0}
        >
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
            {workflows.map((wf: any) => {
              const condCount = Array.isArray(wf.conditionsJson) ? wf.conditionsJson.length : 0;
              const acts = Array.isArray(wf.actionsJson) ? wf.actionsJson : [];
              const brs = Array.isArray(wf.branchesJson) ? wf.branchesJson : [];
              const logic = wf.escalationConfigJson?.conditionLogic || 'AND';

              return (
                <article
                  key={wf.id}
                  className="rounded-panel border border-edge bg-surface p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-ink">{wf.name}</h3>
                        <span className="font-mono text-[11px] text-muted">v{wf.version}</span>
                      </div>
                      {wf.description && (
                        <p className="text-xs text-muted mt-0.5">{wf.description}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <StatusTag
                        tone={wf.isActive ? 'ok' : 'neutral'}
                        label={wf.isActive ? 'ACTIF' : 'PAUSE'}
                      />
                      {wf.isTestMode && <StatusTag tone="warn" label="DRY-RUN" />}
                      {wf.requiresApproval && (
                        <StatusTag
                          tone="brand"
                          label={wf.approvalRoleCode ? `APPROBATION:${wf.approvalRoleCode}` : 'APPROBATION'}
                        />
                      )}
                    </div>
                  </div>

                  {/* Interactive Node Flow Strip */}
                  <div className="flex flex-wrap items-center gap-1.5 rounded-control border border-edge bg-canvas p-2.5 text-[11px]">
                    <span className="inline-flex items-center gap-1 rounded-tag bg-blue-50 border border-blue-200 px-2 py-0.5 font-mono font-medium text-blue-700">
                      <Zap className="h-3 w-3" aria-hidden="true" />
                      {wf.triggerType}
                    </span>
                    <span className="text-muted">-&gt;</span>
                    <span className="inline-flex items-center gap-1 rounded-tag bg-surface border border-edge px-2 py-0.5 font-mono text-ink">
                      IF ({condCount} {logic})
                    </span>
                    {acts.map((a: any, i: number) => (
                      <React.Fragment key={`${a.type}-${i}`}>
                        <span className="text-muted">-&gt;</span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-tag px-2 py-0.5 font-mono border ${
                            a.type === 'DELAY'
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : 'bg-surface border-edge text-ink'
                          }`}
                        >
                          {a.type === 'DELAY' && <Clock className="h-3 w-3" aria-hidden="true" />}
                          {a.type}
                          {a.type === 'DELAY' && a.delayMinutes ? ` (${a.delayMinutes}m)` : ''}
                        </span>
                      </React.Fragment>
                    ))}
                    {brs.length > 0 && (
                      <>
                        <span className="text-muted">-&gt;</span>
                        <span className="inline-flex items-center gap-1 rounded-tag bg-slate-100 border border-slate-300 px-2 py-0.5 font-mono text-ink">
                          <GitBranch className="h-3 w-3" aria-hidden="true" />
                          +{brs.length} branche(s)
                        </span>
                      </>
                    )}
                    {wf.requiresApproval && (
                      <>
                        <span className="text-muted">-&gt;</span>
                        <span className="inline-flex items-center gap-1 rounded-tag bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-mono text-emerald-700">
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          APPROVAL
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-edge">
                    <span className="text-[11px] text-muted tabular-nums">
                      {wf._count?.executions ?? 0} execution(s) | Retries max: {wf.maxRetries}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(wf)}
                        className="inline-flex items-center gap-1 rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        Editer
                      </button>
                      <button
                        type="button"
                        onClick={() => dryRunMutation.mutate(wf.id)}
                        className="rounded-control border border-control bg-canvas px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                      >
                        Tester
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          toggleMutation.mutate({ id: wf.id, isActive: !wf.isActive })
                        }
                        className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                      >
                        {wf.isActive ? 'Mettre en pause' : 'Activer'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </DataStateView>
      </section>

      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-ink">
          Monitoring des Executions Idempotentes, Pauses/Delais, Approbations & Rejeu DLQ
        </h2>
        <DataStateView
          loading={executionsQuery.isLoading}
          error={executionsQuery.error as Error | null}
          empty={executions.length === 0}
          emptyTitle="Aucune execution d automatisation"
          emptyDescription="Les executions apparaissent lors des webhooks leads, formulaires RDV, emails entrants, devis envoyes ou echeances de factures."
        >
          <EnterpriseDataTable
            caption="Executions des workflows"
            rows={executions}
            columns={[
              {
                key: 'createdAt',
                header: 'Horodatage',
                sortable: true,
                render: (ex: any) => (
                  <span className="font-mono text-xs text-muted">
                    {new Date(ex.createdAt).toLocaleString('fr-MA')}
                  </span>
                ),
              },
              {
                key: 'workflow',
                header: 'Workflow',
                render: (ex: any) => (
                  <span className="text-xs font-semibold text-ink">
                    {ex.workflow?.name}
                  </span>
                ),
              },
              {
                key: 'idempotencyKey',
                header: 'Cle Idempotence',
                render: (ex: any) => (
                  <span className="font-mono text-xs text-muted">
                    {ex.idempotencyKey.slice(0, 26)}...
                  </span>
                ),
              },
              {
                key: 'attemptCount',
                header: 'Tentatives',
                render: (ex: any) => (
                  <span className="font-mono text-xs text-ink">{ex.attemptCount}</span>
                ),
              },
              {
                key: 'status',
                header: 'Statut',
                sortable: true,
                render: (ex: any) => (
                  <StatusTag
                    tone={
                      ex.status === 'COMPLETED'
                        ? 'ok'
                        : ex.status === 'DEAD_LETTER' || ex.status === 'FAILED'
                          ? 'err'
                          : ex.status === 'CANCELLED'
                            ? 'neutral'
                            : 'warn'
                    }
                    label={ex.status}
                  />
                ),
              },
              {
                key: 'action',
                header: 'Controles & Logs',
                hideable: false,
                render: (ex: any) => (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedExecution(ex)}
                      className="inline-flex items-center gap-1 rounded-control border border-control bg-canvas px-2 py-1 text-xs text-ink hover:bg-surface"
                    >
                      <Eye className="h-3 w-3" aria-hidden="true" />
                      Logs
                    </button>
                    {ex.status === 'WAITING_APPROVAL' && (
                      <>
                        <button
                          type="button"
                          onClick={() => approveExecMutation.mutate(ex.id)}
                          className="inline-flex items-center gap-1 rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-white"
                        >
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Approuver
                        </button>
                        <button
                          type="button"
                          onClick={() => rejectExecMutation.mutate({ id: ex.id })}
                          className="inline-flex items-center gap-1 rounded-control border border-control bg-surface px-2 py-1 text-xs font-medium text-status-err hover:bg-canvas"
                        >
                          <XCircle className="h-3 w-3" aria-hidden="true" />
                          Rejeter
                        </button>
                      </>
                    )}
                    {ex.status === 'PENDING' && (
                      <button
                        type="button"
                        onClick={() => resumeExecMutation.mutate(ex.id)}
                        className="inline-flex items-center gap-1 rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        <Play className="h-3 w-3" aria-hidden="true" />
                        Reprendre
                      </button>
                    )}
                    {(ex.status === 'RUNNING' || ex.status === 'WAITING_APPROVAL') && (
                      <button
                        type="button"
                        onClick={() => pauseExecMutation.mutate(ex.id)}
                        className="inline-flex items-center gap-1 rounded-control border border-control bg-surface px-2 py-1 text-xs text-ink"
                      >
                        <Pause className="h-3 w-3" aria-hidden="true" />
                        Pause
                      </button>
                    )}
                    {(ex.status === 'DEAD_LETTER' || ex.status === 'FAILED') && (
                      <button
                        type="button"
                        onClick={() => replayExecMutation.mutate(ex.id)}
                        className="inline-flex items-center gap-1 rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-semibold text-ink hover:bg-elevated"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        Rejouer
                      </button>
                    )}
                    {ex.status !== 'COMPLETED' && ex.status !== 'CANCELLED' && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmCancelExec({
                            id: ex.id,
                            workflowName: ex.workflow?.name || ex.id,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-control border border-control bg-surface px-2 py-1 text-xs text-status-err hover:bg-canvas"
                      >
                        <XCircle className="h-3 w-3" aria-hidden="true" />
                        Annuler
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </DataStateView>
      </section>

      {/* Visual Node Workflow Editor Modal */}
      <ModalDialog
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        title={wfForm.id ? 'Editer le Workflow Visuel' : 'Construire un Workflow Visuel (6 Etapes)'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveWorkflowMutation.mutate();
          }}
          className="space-y-3 max-h-[75vh] overflow-y-auto pr-1"
        >
          {validationErrors.length > 0 && (
            <div
              role="alert"
              className="rounded-control border border-status-err-edge bg-status-err-bg p-2.5 text-xs text-status-err space-y-0.5"
            >
              {validationErrors.map((err, i) => (
                <p key={i}>{err}</p>
              ))}
            </div>
          )}

          {/* Node Preview Bar */}
          <div className="rounded-control border border-edge bg-canvas p-2.5 space-y-1">
            <p className="text-[11px] font-semibold text-muted">Graphe d execution cible :</p>
            <div className="flex flex-wrap items-center gap-1 text-[11px] font-mono">
              <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-blue-700">
                {wfForm.triggerType}
              </span>
              <span>-&gt;</span>
              <span className="rounded bg-surface border border-edge px-1.5 py-0.5">
                {wfForm.conditions.length} cond ({wfForm.conditionLogic})
              </span>
              {wfForm.actions.map((a, idx) => (
                <React.Fragment key={idx}>
                  <span>-&gt;</span>
                  <span className="rounded bg-surface border border-edge px-1.5 py-0.5">
                    {idx + 1}. {a.type}
                    {a.type === 'DELAY' ? ` (${a.delayMinutes || 15}m)` : ''}
                  </span>
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="wf-name" className="text-xs font-medium text-ink">
                Nom du workflow <span aria-hidden="true">*</span>
              </label>
              <input
                id="wf-name"
                required
                value={wfForm.name}
                onChange={(e) => setWfForm({ ...wfForm, name: e.target.value })}
                placeholder="Ex: Relance Devis Grand Compte"
                className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs text-ink"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="wf-trig" className="text-xs font-medium text-ink">
                1. TRIGGER (Declencheur)
              </label>
              <select
                id="wf-trig"
                value={wfForm.triggerType}
                onChange={(e) => setWfForm({ ...wfForm, triggerType: e.target.value })}
                className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs text-ink"
              >
                {ALL_TRIGGERS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="wf-desc" className="text-xs font-medium text-ink">
              Description operationnelle
            </label>
            <input
              id="wf-desc"
              value={wfForm.description}
              onChange={(e) => setWfForm({ ...wfForm, description: e.target.value })}
              placeholder="Objectif metier et regles"
              className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs text-ink"
            />
          </div>

          {/* Stage 2: Conditions */}
          <fieldset className="rounded-control border border-edge bg-canvas p-3 space-y-2">
            <div className="flex items-center justify-between">
              <legend className="px-1 text-xs font-semibold text-ink">
                2. CONDITIONS ({wfForm.conditions.length})
              </legend>
              <div className="flex items-center gap-2 text-xs">
                <select
                  aria-label="Logique conditions"
                  value={wfForm.conditionLogic}
                  onChange={(e) =>
                    setWfForm({ ...wfForm, conditionLogic: e.target.value as 'AND' | 'OR' })
                  }
                  className="rounded border border-control bg-surface px-2 py-0.5 text-[11px]"
                >
                  <option value="AND">TOUTES (AND)</option>
                  <option value="OR">AU MOINS UNE (OR)</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setWfForm({
                      ...wfForm,
                      conditions: [...wfForm.conditions, { field: '', operator: 'equals', value: '' }],
                    })
                  }
                  className="rounded border border-control bg-surface px-2 py-0.5 text-[11px] font-medium"
                >
                  + Condition
                </button>
              </div>
            </div>
            {wfForm.conditions.map((c, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <input
                  aria-label="Champ condition"
                  value={c.field}
                  onChange={(e) => {
                    const next = [...wfForm.conditions];
                    next[idx] = { ...next[idx], field: e.target.value };
                    setWfForm({ ...wfForm, conditions: next });
                  }}
                  placeholder="Champ (ex: email)"
                  className="col-span-4 rounded-control border border-control bg-surface px-2 py-1 text-xs"
                />
                <select
                  aria-label="Operateur condition"
                  value={c.operator}
                  onChange={(e) => {
                    const next = [...wfForm.conditions];
                    next[idx] = { ...next[idx], operator: e.target.value };
                    setWfForm({ ...wfForm, conditions: next });
                  }}
                  className="col-span-3 rounded-control border border-control bg-surface px-2 py-1 text-xs"
                >
                  <option value="exists">exists</option>
                  <option value="equals">equals</option>
                  <option value="not_equals">not_equals</option>
                  <option value="contains">contains</option>
                  <option value="not_contains">not_contains</option>
                  <option value="in">in</option>
                  <option value="gt">gt</option>
                  <option value="lt">lt</option>
                </select>
                <input
                  aria-label="Valeur condition"
                  disabled={c.operator === 'exists'}
                  value={c.value}
                  onChange={(e) => {
                    const next = [...wfForm.conditions];
                    next[idx] = { ...next[idx], value: e.target.value };
                    setWfForm({ ...wfForm, conditions: next });
                  }}
                  placeholder="Valeur"
                  className="col-span-4 rounded-control border border-control bg-surface px-2 py-1 text-xs disabled:opacity-50"
                />
                <button
                  type="button"
                  aria-label="Retirer condition"
                  onClick={() =>
                    setWfForm({
                      ...wfForm,
                      conditions: wfForm.conditions.filter((_, i) => i !== idx),
                    })
                  }
                  className="col-span-1 inline-flex justify-center text-muted hover:text-status-err"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </fieldset>

          {/* Stage 3: Ordered Action Nodes */}
          <fieldset className="rounded-control border border-edge bg-canvas p-3 space-y-2">
            <div className="flex items-center justify-between">
              <legend className="px-1 text-xs font-semibold text-ink">
                3. SEQUENCE DE NOEUDS & ACTIONS ({wfForm.actions.length})
              </legend>
              <button
                type="button"
                onClick={() =>
                  setWfForm({
                    ...wfForm,
                    actions: [...wfForm.actions, { type: 'NOTIFY_OWNER', title: '' }],
                  })
                }
                className="rounded border border-control bg-surface px-2 py-0.5 text-[11px] font-medium"
              >
                + Ajouter un Noeud
              </button>
            </div>
            <div className="space-y-1.5">
              {wfForm.actions.map((act, idx) => (
                <div
                  key={idx}
                  className="rounded-control border border-edge bg-surface p-2 grid grid-cols-12 gap-1.5 items-center"
                >
                  <span className="col-span-1 font-mono text-[11px] text-muted text-center">
                    #{idx + 1}
                  </span>
                  <select
                    aria-label={`Action node ${idx + 1}`}
                    value={act.type}
                    onChange={(e) => {
                      const next = [...wfForm.actions];
                      next[idx] = { ...next[idx], type: e.target.value };
                      setWfForm({ ...wfForm, actions: next });
                    }}
                    className="col-span-5 rounded border border-control bg-canvas px-2 py-1 font-mono text-[11px]"
                  >
                    {ALL_ACTIONS.map((typeOption) => (
                      <option key={typeOption} value={typeOption}>
                        {typeOption}
                      </option>
                    ))}
                  </select>

                  {act.type === 'DELAY' ? (
                    <input
                      type="number"
                      min={1}
                      aria-label="Delai en minutes"
                      value={act.delayMinutes ?? 15}
                      onChange={(e) => {
                        const next = [...wfForm.actions];
                        next[idx] = { ...next[idx], delayMinutes: Number(e.target.value) };
                        setWfForm({ ...wfForm, actions: next });
                      }}
                      placeholder="Minutes"
                      className="col-span-4 rounded border border-control bg-canvas px-2 py-1 text-xs"
                    />
                  ) : act.type === 'CHANGE_PIPELINE_STAGE' ? (
                    <input
                      aria-label="Code etape pipeline"
                      value={act.stageCode || ''}
                      onChange={(e) => {
                        const next = [...wfForm.actions];
                        next[idx] = { ...next[idx], stageCode: e.target.value };
                        setWfForm({ ...wfForm, actions: next });
                      }}
                      placeholder="stageCode (ex: QUALIFIED)"
                      className="col-span-4 rounded border border-control bg-canvas px-2 py-1 text-xs"
                    />
                  ) : (
                    <input
                      aria-label="Parametre titre action"
                      value={act.title || ''}
                      onChange={(e) => {
                        const next = [...wfForm.actions];
                        next[idx] = { ...next[idx], title: e.target.value };
                        setWfForm({ ...wfForm, actions: next });
                      }}
                      placeholder="Titre / libelle action"
                      className="col-span-4 rounded border border-control bg-canvas px-2 py-1 text-xs"
                    />
                  )}

                  <div className="col-span-2 flex items-center justify-end gap-1">
                    <button
                      type="button"
                      aria-label="Monter noeud"
                      onClick={() => moveAction(idx, -1)}
                      className="text-muted hover:text-ink"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Descendre noeud"
                      onClick={() => moveAction(idx, 1)}
                      className="text-muted hover:text-ink"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Supprimer noeud"
                      onClick={() =>
                        setWfForm({
                          ...wfForm,
                          actions: wfForm.actions.filter((_, i) => i !== idx),
                        })
                      }
                      className="text-muted hover:text-status-err"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </fieldset>

          {/* Stage 3B: Conditional Branches */}
          <fieldset className="rounded-control border border-edge bg-canvas p-3 space-y-2">
            <div className="flex items-center justify-between">
              <legend className="px-1 text-xs font-semibold text-ink">
                3B. BRANCHES CONDITIONNELLES ({wfForm.branches.length})
              </legend>
              <button
                type="button"
                onClick={() =>
                  setWfForm({
                    ...wfForm,
                    branches: [
                      ...wfForm.branches,
                      {
                        name: `Branche #${wfForm.branches.length + 1}`,
                        conditionLogic: 'AND',
                        conditions: [{ field: 'amountMad', operator: 'gt', value: '50000' }],
                        actions: [{ type: 'NOTIFY_MANAGER', title: 'Alerte branche' }],
                      },
                    ],
                  })
                }
                className="rounded border border-control bg-surface px-2 py-0.5 text-[11px] font-medium"
              >
                + Ajouter Branche
              </button>
            </div>
            {wfForm.branches.map((br, bIdx) => (
              <div
                key={bIdx}
                className="rounded-control border border-edge bg-surface p-2 space-y-1.5 text-xs"
              >
                <div className="flex items-center gap-1.5">
                  <input
                    aria-label={`Nom branche ${bIdx + 1}`}
                    value={br.name}
                    onChange={(e) => {
                      const next = [...wfForm.branches];
                      next[bIdx] = { ...next[bIdx], name: e.target.value };
                      setWfForm({ ...wfForm, branches: next });
                    }}
                    className="flex-1 rounded border border-control bg-canvas px-2 py-1 text-xs"
                  />
                  <select
                    aria-label={`Action branche ${bIdx + 1}`}
                    value={br.actions[0]?.type || 'NOTIFY_MANAGER'}
                    onChange={(e) => {
                      const next = [...wfForm.branches];
                      const existingActions = next[bIdx].actions || [];
                      next[bIdx] = {
                        ...next[bIdx],
                        actions:
                          existingActions.length > 0
                            ? existingActions.map((act, idx) =>
                                idx === 0 ? { ...act, type: e.target.value } : act,
                              )
                            : [{ type: e.target.value }],
                      };
                      setWfForm({ ...wfForm, branches: next });
                    }}
                    className="rounded border border-control bg-canvas px-2 py-1 font-mono text-[11px]"
                  >
                    {ALL_ACTIONS.map((typeOption) => (
                      <option key={typeOption} value={typeOption}>
                        {typeOption}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label="Supprimer branche"
                    onClick={() =>
                      setWfForm({
                        ...wfForm,
                        branches: wfForm.branches.filter((_, i) => i !== bIdx),
                      })
                    }
                    className="text-muted hover:text-status-err"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                {br.conditions[0] && (
                  <div className="grid grid-cols-3 gap-1">
                    <input
                      aria-label="Champ condition branche"
                      value={br.conditions[0].field}
                      onChange={(e) => {
                        const next = [...wfForm.branches];
                        next[bIdx] = {
                          ...next[bIdx],
                          conditions: next[bIdx].conditions.map((cond, idx) =>
                            idx === 0 ? { ...cond, field: e.target.value } : cond,
                          ),
                        };
                        setWfForm({ ...wfForm, branches: next });
                      }}
                      placeholder="Champ"
                      className="rounded border border-control bg-canvas px-2 py-1 text-[11px]"
                    />
                    <select
                      aria-label="Operateur branche"
                      value={br.conditions[0].operator}
                      onChange={(e) => {
                        const next = [...wfForm.branches];
                        next[bIdx] = {
                          ...next[bIdx],
                          conditions: next[bIdx].conditions.map((cond, idx) =>
                            idx === 0 ? { ...cond, operator: e.target.value } : cond,
                          ),
                        };
                        setWfForm({ ...wfForm, branches: next });
                      }}
                      className="rounded border border-control bg-canvas px-2 py-1 text-[11px]"
                    >
                      <option value="exists">exists</option>
                      <option value="equals">equals</option>
                      <option value="contains">contains</option>
                      <option value="gt">gt</option>
                      <option value="lt">lt</option>
                    </select>
                    <input
                      aria-label="Valeur branche"
                      disabled={br.conditions[0].operator === 'exists'}
                      value={br.conditions[0].value}
                      onChange={(e) => {
                        const next = [...wfForm.branches];
                        next[bIdx] = {
                          ...next[bIdx],
                          conditions: next[bIdx].conditions.map((cond, idx) =>
                            idx === 0 ? { ...cond, value: e.target.value } : cond,
                          ),
                        };
                        setWfForm({ ...wfForm, branches: next });
                      }}
                      placeholder="Valeur"
                      className="rounded border border-control bg-canvas px-2 py-1 text-[11px]"
                    />
                  </div>
                )}
              </div>
            ))}
          </fieldset>

          {/* Stage 4: Governance */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-control border border-edge bg-canvas p-3 text-xs">
            <label className="flex items-center gap-2 font-medium text-ink">
              <input
                type="checkbox"
                checked={wfForm.requiresApproval}
                onChange={(e) =>
                  setWfForm({ ...wfForm, requiresApproval: e.target.checked })
                }
              />
              4. Exiger approbation humaine
            </label>
            <label className="flex items-center gap-2 font-medium text-ink">
              <input
                type="checkbox"
                checked={wfForm.isTestMode}
                onChange={(e) => setWfForm({ ...wfForm, isTestMode: e.target.checked })}
              />
              Mode Simulation (Dry-Run)
            </label>
            {wfForm.requiresApproval && (
              <div className="sm:col-span-2 flex flex-col gap-1 pt-1">
                <label htmlFor="wf-role" className="text-[11px] font-medium text-ink">
                  Role requis pour approbation
                </label>
                <select
                  id="wf-role"
                  value={wfForm.approvalRoleCode}
                  onChange={(e) => setWfForm({ ...wfForm, approvalRoleCode: e.target.value })}
                  className="rounded-control border border-control bg-surface px-2.5 py-1.5 text-xs"
                >
                  {APPROVAL_ROLES.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={() => validateWorkflowMutation.mutate(wfForm)}
              disabled={validateWorkflowMutation.isPending}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-canvas"
            >
              Valider le Graphe
            </button>
            <button
              type="submit"
              disabled={saveWorkflowMutation.isPending}
              className="flex-1 rounded-control bg-brand hover:bg-brand-hover px-4 py-2 text-xs font-semibold text-white"
            >
              {wfForm.id ? 'Mettre a jour le Workflow' : 'Enregistrer et Activer le Workflow'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Execution Step Logs Inspector Modal */}
      <ModalDialog
        open={Boolean(selectedExecution)}
        onClose={() => setSelectedExecution(null)}
        title={`Trace Execution : ${selectedExecution?.workflow?.name || ''}`}
      >
        {selectedExecution && (
          <div className="space-y-3 text-xs max-h-[70vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-2">
              <span className="font-mono text-muted">{selectedExecution.idempotencyKey}</span>
              <StatusTag tone="brand" label={selectedExecution.status} />
            </div>
            {selectedExecution.errorMessage && (
              <div className="rounded-control border border-status-err-edge bg-status-err-bg p-2.5 text-status-err">
                {selectedExecution.errorMessage}
              </div>
            )}
            <div className="space-y-1.5">
              <h3 className="font-semibold text-ink">Journal des Etapes Idempotentes</h3>
              {(Array.isArray(selectedExecution.stepLogsJson)
                ? selectedExecution.stepLogsJson
                : []
              ).map((entry: any, i: number) => (
                <div
                  key={i}
                  className="rounded-control border border-edge bg-canvas p-2 font-mono text-[11px] space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-ink">
                      {entry.action || entry.step || `Etape ${i + 1}`}
                    </span>
                    <StatusTag
                      tone={
                        entry.status === 'OK'
                          ? 'ok'
                          : entry.status === 'ERROR'
                            ? 'err'
                            : 'warn'
                      }
                      label={entry.status || 'INFO'}
                    />
                  </div>
                  {entry.detail && (
                    <pre className="whitespace-pre-wrap text-[10.5px] text-muted overflow-x-auto">
                      {JSON.stringify(entry.detail, null, 2)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(confirmCancelExec)}
        onClose={() => setConfirmCancelExec(null)}
        title="Annuler cette execution de workflow ?"
        description={`L'execution du workflow "${confirmCancelExec?.workflowName || ''}" sera arretee definitivement.`}
        confirmLabel="Annuler l'execution"
        destructive
        busy={cancelExecMutation.isPending}
        onConfirm={() => {
          if (!confirmCancelExec) return;
          cancelExecMutation.mutate(confirmCancelExec.id);
          setConfirmCancelExec(null);
        }}
      />
    </div>
  );
}
