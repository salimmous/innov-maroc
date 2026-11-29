'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import {
  DataStateView,
  EnterpriseDataTable,
  KpiMetricCard,
  ModalDialog,
  PageHeader,
  StatusTag,
} from '@/components/ui/primitives';

const ALL_TRIGGERS = [
  'NEW_LEAD',
  'NEW_WEBSITE_LEAD',
  'INCOMING_EMAIL',
  'INCOMING_WHATSAPP',
  'NEW_FACEBOOK_LEAD',
  'APPOINTMENT_REQUEST',
  'CUSTOMER_REPLY',
  'QUOTATION_SENT',
  'PAYMENT_RECEIVED',
  'INVOICE_OVERDUE',
  'REGISTRATION_CONFIRMED',
  'TRAINING_APPROACHING',
  'TRAINING_COMPLETED',
  'CUSTOMER_INACTIVE',
];

const ALL_ACTIONS = [
  'CREATE_CONTACT',
  'UPDATE_CUSTOMER',
  'ASSIGN_OWNER',
  'CHANGE_PIPELINE_STAGE',
  'CREATE_FOLLOW_UP_TASK',
  'SEND_APPROVED_MESSAGE',
  'PREPARE_AI_EMAIL_DRAFT',
  'NOTIFY_MANAGER',
  'NOTIFY_OWNER',
  'CREATE_APPOINTMENT_REQUEST',
  'CREATE_QUOTATION_DRAFT',
  'ADD_MARKETING_SEGMENT',
  'CLASSIFY_LEAD_AI',
  'CALCULATE_PRIORITY',
  'ESCALATE',
];

export default function AutomationsBuilderPage() {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<any | null>(null);
  const [wfForm, setWfForm] = useState({
    name: '',
    description: '',
    triggerType: 'NEW_WEBSITE_LEAD',
    conditions: [{ field: 'email', operator: 'exists', value: '' }],
    actions: ['CLASSIFY_LEAD_AI', 'CREATE_FOLLOW_UP_TASK'] as string[],
    requiresApproval: false,
    isTestMode: false,
    maxRetries: 3,
  });

  const workflowsQuery = useQuery({
    queryKey: ['automation-workflows'],
    queryFn: () => apiFetch<any[]>('/automations/workflows'),
  });

  const executionsQuery = useQuery({
    queryKey: ['automation-executions'],
    queryFn: () => apiFetch<any[]>('/automations/executions'),
  });

  const createWorkflowMutation = useMutation({
    mutationFn: () =>
      apiFetch('/automations/workflows', {
        method: 'POST',
        body: JSON.stringify({
          name: wfForm.name,
          description: wfForm.description,
          triggerType: wfForm.triggerType,
          requiresApproval: wfForm.requiresApproval,
          isTestMode: wfForm.isTestMode,
          maxRetries: Number(wfForm.maxRetries),
          conditions: wfForm.conditions.map((c) => ({
            field: c.field,
            operator: c.operator,
            ...(c.operator !== 'exists' ? { value: c.value } : {}),
          })),
          actions: wfForm.actions.map((type) => ({ type, dueInHours: 24 })),
        }),
      }),
    onSuccess: () => {
      setCreateOpen(false);
      queryClient.invalidateQueries({ queryKey: ['automation-workflows'] });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/automations/workflows/${id}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['automation-workflows'] }),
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
        }),
      }),
    onSuccess: (res: any) => setDryRunResult(res.data),
  });

  const approveExecMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/automations/executions/${id}/approve`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['automation-executions'] }),
  });

  const replayExecMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/automations/executions/${id}/replay`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['automation-executions'] }),
  });

  const workflows = workflowsQuery.data?.data || [];
  const executions = executionsQuery.data?.data || [];
  const waitingCount = executions.filter((e: any) => e.status === 'WAITING_APPROVAL').length;
  const dlqCount = executions.filter((e: any) => e.status === 'DEAD_LETTER').length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Automation Builder"
        description="Workflows visuels en 6 etapes (Trigger, Conditions, Branches, Actions, Validation, Monitoring) avec mode test et rejeu Dead-Letter."
        actions={
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
          >
            + Construire un Workflow
          </button>
        }
      />

      {/* Visual 6-Stage Pipeline Architecture Strip */}
      <ol
        aria-label="Architecture en 6 etapes du moteur d automatisation"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 m-0 p-0 list-none text-xs"
      >
        {[
          ['1. TRIGGER', '14 declencheurs temps reel'],
          ['2. CONDITIONS', 'Filtrage deterministe JSON'],
          ['3. ACTIONS', '15 actions CRM / IA / Finance'],
          ['4. APPROVAL', 'Validation humaine sur sensible'],
          ['5. EXECUTION', 'Idempotence + verrous + retries'],
          ['6. MONITORING', 'Audit, DLQ & rejeu manuel'],
        ].map(([step, desc]) => (
          <li
            key={step}
            className="rounded-panel border border-edge bg-surface px-3 py-2 space-y-0.5"
          >
            <div className="font-mono font-semibold text-brand">{step}</div>
            <div className="text-muted text-[11px]">{desc}</div>
          </li>
        ))}
      </ol>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiMetricCard
          label="Workflows Actifs"
          value={workflows.filter((w: any) => w.isActive).length}
          subtext={`Sur ${workflows.length} regles versionnees`}
        />
        <KpiMetricCard
          label="Executions Tracees"
          value={executions.length}
          subtext="Cle d idempotence unique"
        />
        <KpiMetricCard
          label="En Attente Accord"
          value={waitingCount}
          subtext="Porte validation humaine"
          tone={waitingCount > 0 ? 'warn' : 'ok'}
        />
        <KpiMetricCard
          label="Dead-Letter Queue"
          value={dlqCount}
          subtext="Rejeu manuel securise"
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
              Simulation Dry-Run : {dryRunResult.workflowName} (v{dryRunResult.version})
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
            <strong>{dryRunResult.conditionsMatched ? 'OUI' : 'NON'}</strong> | Plan simule :{' '}
            {(dryRunResult.simulatedPlan || [])
              .map((s: any) => `${s.step}. ${s.actionType}`)
              .join(' -> ') || 'Aucune action'}
          </div>
        </section>
      )}

      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-ink">Regles d Automatisation Configurees</h2>
        <DataStateView
          loading={workflowsQuery.isLoading}
          error={workflowsQuery.error as Error | null}
          empty={workflows.length === 0}
        >
          <EnterpriseDataTable
            caption="Workflows d automatisation"
            rows={workflows}
            columns={[
              {
                key: 'name',
                header: 'Workflow & Version',
                sortable: true,
                render: (wf: any) => (
                  <div className="text-xs">
                    <div className="font-semibold text-ink">
                      {wf.name}{' '}
                      <span className="font-mono text-[11px] text-muted">(v{wf.version})</span>
                    </div>
                    <div className="text-muted">{wf.description}</div>
                  </div>
                ),
              },
              {
                key: 'triggerType',
                header: 'Declencheur (Trigger)',
                sortable: true,
                render: (wf: any) => (
                  <span className="font-mono text-xs text-brand">{wf.triggerType}</span>
                ),
              },
              {
                key: 'pipeline',
                header: 'Actions & Gouvernance',
                render: (wf: any) => (
                  <div className="text-xs space-y-0.5">
                    <div className="font-mono text-ink">
                      {(wf.actionsJson || []).map((a: any) => a.type).join(' -> ')}
                    </div>
                    <div className="text-muted">
                      {wf.requiresApproval ? 'Validation requise' : 'Autonome controle'} | Max retries:{' '}
                      {wf.maxRetries}
                    </div>
                  </div>
                ),
              },
              {
                key: 'isActive',
                header: 'Statut',
                render: (wf: any) => (
                  <div className="flex flex-wrap gap-1">
                    <StatusTag
                      tone={wf.isActive ? 'ok' : 'neutral'}
                      label={wf.isActive ? 'Actif' : 'Pause'}
                    />
                    {wf.isTestMode && <StatusTag tone="warn" label="TEST MODE" />}
                  </div>
                ),
              },
              {
                key: 'toggle',
                header: 'Controles',
                hideable: false,
                render: (wf: any) => (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => dryRunMutation.mutate(wf.id)}
                      className="rounded-control border border-control bg-canvas px-2 py-1 text-xs font-medium text-ink hover:bg-elevated"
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
                      {wf.isActive ? 'Pause' : 'Activer'}
                    </button>
                  </div>
                ),
              },
            ]}
          />
        </DataStateView>
      </section>

      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-ink">
          Monitoring des Executions Idempotentes, Approbations & Rejeu DLQ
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
                    {ex.idempotencyKey.slice(0, 28)}...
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
                          : 'warn'
                    }
                    label={ex.status}
                  />
                ),
              },
              {
                key: 'action',
                header: 'Action / Reprise',
                hideable: false,
                render: (ex: any) =>
                  ex.status === 'WAITING_APPROVAL' ? (
                    <button
                      type="button"
                      onClick={() => approveExecMutation.mutate(ex.id)}
                      className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                    >
                      Approuver & Executer
                    </button>
                  ) : ex.status === 'DEAD_LETTER' || ex.status === 'FAILED' ? (
                    <button
                      type="button"
                      onClick={() => replayExecMutation.mutate(ex.id)}
                      className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-semibold text-ink hover:bg-elevated"
                    >
                      Rejouer (Replay)
                    </button>
                  ) : (
                    <span className="text-xs text-muted">-</span>
                  ),
              },
            ]}
          />
        </DataStateView>
      </section>

      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Construire un Workflow Visuel (6 Etapes)"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createWorkflowMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="wf-name" className="text-xs font-medium text-ink">
              Nom du workflow <span aria-hidden="true">*</span>
            </label>
            <input
              id="wf-name"
              required
              value={wfForm.name}
              onChange={(e) => setWfForm({ ...wfForm, name: e.target.value })}
              placeholder="Ex: Relance Devis Envoye & Notification Manager"
              className="rounded-control border border-control bg-surface px-3 py-2 text-sm text-ink"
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
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              {ALL_TRIGGERS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <fieldset className="rounded-control border border-edge bg-canvas p-3 space-y-2">
            <legend className="px-1 text-xs font-semibold text-ink">
              2. CONDITIONS ({wfForm.conditions.length})
            </legend>
            {wfForm.conditions.map((c, idx) => (
              <div key={idx} className="grid grid-cols-3 gap-2">
                <input
                  aria-label="Champ condition"
                  value={c.field}
                  onChange={(e) => {
                    const next = [...wfForm.conditions];
                    next[idx] = { ...next[idx], field: e.target.value };
                    setWfForm({ ...wfForm, conditions: next });
                  }}
                  placeholder="Champ (ex: email)"
                  className="rounded-control border border-control bg-surface px-2 py-1 text-xs"
                />
                <select
                  aria-label="Operateur condition"
                  value={c.operator}
                  onChange={(e) => {
                    const next = [...wfForm.conditions];
                    next[idx] = { ...next[idx], operator: e.target.value };
                    setWfForm({ ...wfForm, conditions: next });
                  }}
                  className="rounded-control border border-control bg-surface px-2 py-1 text-xs"
                >
                  <option value="exists">exists</option>
                  <option value="equals">equals</option>
                  <option value="not_equals">not_equals</option>
                  <option value="contains">contains</option>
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
                  className="rounded-control border border-control bg-surface px-2 py-1 text-xs"
                />
              </div>
            ))}
          </fieldset>

          <fieldset className="rounded-control border border-edge bg-canvas p-3">
            <legend className="px-1 text-xs font-semibold text-ink">
              3. ACTIONS ({wfForm.actions.length} selectionnee(s))
            </legend>
            <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-1">
              {ALL_ACTIONS.map((act) => {
                const checked = wfForm.actions.includes(act);
                return (
                  <div key={act} className="flex items-center gap-2 text-xs">
                    <input
                      id={`act-${act}`}
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...wfForm.actions, act]
                          : wfForm.actions.filter((a) => a !== act);
                        setWfForm({ ...wfForm, actions: next });
                      }}
                    />
                    <label htmlFor={`act-${act}`} className="font-mono text-[11px] text-ink">
                      {act}
                    </label>
                  </div>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2 font-medium text-ink">
              <input
                type="checkbox"
                checked={wfForm.requiresApproval}
                onChange={(e) =>
                  setWfForm({ ...wfForm, requiresApproval: e.target.checked })
                }
              />
              4. Exiger approbation humaine avant execution
            </label>
            <label className="flex items-center gap-2 font-medium text-ink">
              <input
                type="checkbox"
                checked={wfForm.isTestMode}
                onChange={(e) => setWfForm({ ...wfForm, isTestMode: e.target.checked })}
              />
              Mode Simulation (Test Mode sans effet de bord)
            </label>
          </div>

          <button
            type="submit"
            disabled={createWorkflowMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Enregistrer et Activer le Workflow
          </button>
        </form>
      </ModalDialog>
    </div>
  );
}
