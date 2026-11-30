'use client';

import React, { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  Coins,
  Cpu,
  FlaskConical,
  Pause,
  Play,
  Plus,
  Send,
  Settings2,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import {
  DataStateView,
  EmptyState,
  EnterpriseDataTable,
  KPIWidget,
  PageHeader,
  SideDrawer,
  StatusBadge,
} from '@/components/ui';

type AiTab =
  | 'agents'
  | 'skills'
  | 'gateway'
  | 'memory'
  | 'evaluations'
  | 'executions';

const VALID_TABS: AiTab[] = [
  'agents',
  'skills',
  'gateway',
  'memory',
  'evaluations',
  'executions',
];

export default function AiAgentsEnterprisePage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const paramTab = searchParams.get('tab') as AiTab | null;
  const [tab, setTab] = useState<AiTab>(
    paramTab && VALID_TABS.includes(paramTab) ? paramTab : 'agents',
  );
  const [coreOnly, setCoreOnly] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (paramTab && VALID_TABS.includes(paramTab) && paramTab !== tab) {
      setTab(paramTab);
    }
  }, [paramTab, tab]);

  const switchTab = (next: AiTab) => {
    setTab(next);
    router.replace(`/ai-agents?tab=${next}`, { scroll: false });
  };

  // Workforce action execution drawer
  const [runDrawerAgent, setRunDrawerAgent] = useState<any | null>(null);
  const [runActionKey, setRunActionKey] = useState('classify_intent');
  const [runInputText, setRunInputText] = useState(
    'Bonjour, nous cherchons une formation intra-entreprise Achats a Casablanca pour 10 participants.',
  );
  const [runResult, setRunResult] = useState<any | null>(null);

  // Instruction version drawer
  const [editingAgent, setEditingAgent] = useState<any | null>(null);
  const [changeNotes, setChangeNotes] = useState('');

  // Skill creation drawer
  const [createSkillOpen, setCreateSkillOpen] = useState(false);
  const [skillForm, setSkillForm] = useState({
    slug: '',
    name: '',
    category: 'OPERATIONS',
    description: '',
    handlerKey: 'classify_intent',
    instructions: '',
  });

  // Customer Memory creation drawer
  const [createMemOpen, setCreateMemOpen] = useState(false);
  const [memForm, setMemForm] = useState({
    channel: 'WHATSAPP',
    memoryType: 'CONVERSATION_FACT',
    summary: '',
  });

  const agentsQuery = useQuery({
    queryKey: ['ai-workforce-agents', coreOnly],
    queryFn: () => apiFetch<any[]>(`/ai/workforce/agents?coreOnly=${coreOnly}`),
  });

  const skillsQuery = useQuery({
    queryKey: ['ai-skills-registry'],
    queryFn: () => apiFetch<any[]>('/ai/skills'),
  });

  const gatewayPoliciesQuery = useQuery({
    queryKey: ['ai-gateway-policies'],
    queryFn: () => apiFetch<any>('/ai/gateway/policies'),
  });

  const gatewayTelemetryQuery = useQuery({
    queryKey: ['ai-gateway-telemetry'],
    queryFn: () => apiFetch<any>('/ai/gateway/telemetry'),
  });

  const memoryQuery = useQuery({
    queryKey: ['ai-customer-memory'],
    queryFn: () => apiFetch<any[]>('/ai/memory'),
  });

  const knowledgeQuery = useQuery({
    queryKey: ['ai-knowledge'],
    queryFn: () => apiFetch<any[]>('/ai/knowledge'),
  });

  const evalCasesQuery = useQuery({
    queryKey: ['ai-eval-cases'],
    queryFn: () => apiFetch<any[]>('/ai/evaluations/cases'),
  });

  const evalRunsQuery = useQuery({
    queryKey: ['ai-eval-runs'],
    queryFn: () => apiFetch<any[]>('/ai/evaluations/runs'),
  });

  const executionsQuery = useQuery({
    queryKey: ['ai-executions'],
    queryFn: () => apiFetch<any[]>('/ai/executions'),
  });

  const executeActionMutation = useMutation({
    mutationFn: () =>
      apiFetch<any>('/ai/workforce/execute', {
        method: 'POST',
        body: JSON.stringify({
          agentSlug: runDrawerAgent?.slug || 'ai-supervisor',
          actionKey: runActionKey,
          inputText: runInputText,
        }),
      }),
    onSuccess: (res) => {
      setRunResult(res.data);
      queryClient.invalidateQueries({ queryKey: ['ai-executions'] });
      queryClient.invalidateQueries({ queryKey: ['ai-gateway-telemetry'] });
      queryClient.invalidateQueries({ queryKey: ['ai-workforce-agents'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const publishInstructionsMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/ai/workforce/agents/${editingAgent.id}/instructions`, {
        method: 'POST',
        body: JSON.stringify({
          systemPrompt: editingAgent.systemPrompt,
          changeNotes: changeNotes || 'Updated production instructions',
        }),
      }),
    onSuccess: (res) => {
      setEditingAgent(null);
      setChangeNotes('');
      setFeedback(`Nouvelle version d instructions v${res.data.version} publiee et auditee.`);
      queryClient.invalidateQueries({ queryKey: ['ai-workforce-agents'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const pauseResumeMutation = useMutation({
    mutationFn: ({ id, pause }: { id: string; pause: boolean }) =>
      apiFetch(`/ai/agents/${id}/${pause ? 'pause' : 'resume'}`, {
        method: 'POST',
        body: JSON.stringify(pause ? { reason: 'Pause manuelle operateur' } : {}),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['ai-workforce-agents'] }),
    onError: (err) => setFeedback((err as Error).message),
  });

  const createSkillMutation = useMutation({
    mutationFn: () =>
      apiFetch('/ai/skills', {
        method: 'POST',
        body: JSON.stringify(skillForm),
      }),
    onSuccess: () => {
      setCreateSkillOpen(false);
      setSkillForm({
        slug: '',
        name: '',
        category: 'OPERATIONS',
        description: '',
        handlerKey: 'classify_intent',
        instructions: '',
      });
      setFeedback('Nouveau skill versionne ajoute au Skills Registry.');
      queryClient.invalidateQueries({ queryKey: ['ai-skills-registry'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const publishSkillVersionMutation = useMutation({
    mutationFn: (skillId: string) =>
      apiFetch(`/ai/skills/${skillId}/versions`, {
        method: 'POST',
        body: JSON.stringify({
          changelog: 'Production schema and guardrail refresh',
          activate: true,
        }),
      }),
    onSuccess: (res) => {
      setFeedback(`Version v${res.data.version} du skill activee.`);
      queryClient.invalidateQueries({ queryKey: ['ai-skills-registry'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const recordMemoryMutation = useMutation({
    mutationFn: () =>
      apiFetch('/ai/memory', {
        method: 'POST',
        body: JSON.stringify(memForm),
      }),
    onSuccess: () => {
      setCreateMemOpen(false);
      setMemForm({ channel: 'WHATSAPP', memoryType: 'CONVERSATION_FACT', summary: '' });
      setFeedback('Entree enregistree dans la memoire conversationnelle client.');
      queryClient.invalidateQueries({ queryKey: ['ai-customer-memory'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const runEvalSuiteMutation = useMutation({
    mutationFn: () =>
      apiFetch<any>('/ai/evaluations/run', {
        method: 'POST',
        body: JSON.stringify({ agentSlug: 'ALL' }),
      }),
    onSuccess: (res) => {
      setFeedback(
        `Evaluation 5 langues executee : ${res.data.passedCases}/${res.data.totalCases} reussis (${res.data.passRatePercent}%).`,
      );
      queryClient.invalidateQueries({ queryKey: ['ai-eval-runs'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const reviewExecutionMutation = useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) =>
      apiFetch(`/ai/executions/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ approve }),
      }),
    onSuccess: () => {
      setFeedback('Decision d approbation IA enregistree dans le journal d audit.');
      queryClient.invalidateQueries({ queryKey: ['ai-executions'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const agents: any[] = agentsQuery.data?.data || [];
  const skills: any[] = skillsQuery.data?.data || [];
  const gatewayPolicies: any = gatewayPoliciesQuery.data?.data;
  const telemetry: any = gatewayTelemetryQuery.data?.data;
  const memoryEntries: any[] = memoryQuery.data?.data || [];
  const knowledgeDocs: any[] = knowledgeQuery.data?.data || [];
  const evalCases: any[] = evalCasesQuery.data?.data || [];
  const evalRuns: any[] = evalRunsQuery.data?.data || [];
  const executions: any[] = executionsQuery.data?.data || [];

  const activeAgentsCount = agents.filter((a) => !a.isPaused && a.isActive !== false).length;
  const pendingApprovals = executions.filter(
    (e) => e.approvalStatus === 'PENDING_APPROVAL' || e.status === 'WAITING_APPROVAL',
  ).length;
  const latestRun = evalRuns[0] || null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="AI Workforce & Orchestration Control Center"
        description="7 agents autonomes gouvernes, Skills Registry versionne, Model Gateway dynamique, memoire client isolee, evaluation 5 langues (FR, Darija, AR, EN, ES) et protection prompt injection."
        actions={
          <>
            <button
              type="button"
              disabled={runEvalSuiteMutation.isPending}
              onClick={() => {
                switchTab('evaluations');
                runEvalSuiteMutation.mutate();
              }}
              className="inline-flex items-center gap-1.5 rounded-control border border-control bg-surface hover:bg-canvas px-3 py-1.5 text-xs font-medium text-ink"
            >
              <FlaskConical className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              <span>
                {runEvalSuiteMutation.isPending
                  ? 'Evaluation...'
                  : 'Lancer Eval 5 Langues'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRunDrawerAgent(agents[0] || { slug: 'ai-supervisor', name: 'AI Supervisor' });
                setRunResult(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white"
            >
              <Bot className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tester Agent Autonome</span>
            </button>
          </>
        }
      />

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-panel border border-status-ok-edge bg-status-ok-bg px-4 py-2.5 text-xs text-status-ok-ink"
        >
          <span className="font-medium">{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline min-h-0"
          >
            Fermer
          </button>
        </div>
      )}

      {/* 6 Control Center KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <KPIWidget
          label="Active Workforce"
          value={`${activeAgentsCount} / ${agents.length}`}
          subtext={coreOnly ? '7 agents coeurs' : 'Tous agents'}
          tone="success"
          icon={<Bot className="h-3.5 w-3.5" />}
        />
        <KPIWidget
          label="Skills Registry"
          value={skills.length}
          subtext="Skills versionnes actifs"
          icon={<Wrench className="h-3.5 w-3.5" />}
          onAction={() => switchTab('skills')}
        />
        <KPIWidget
          label="Tasks Executed"
          value={telemetry?.summary?.totalExecutions ?? executions.length}
          subtext={`Latence moy. ${telemetry?.summary?.avgLatencyMs ?? 0} ms`}
          icon={<Activity className="h-3.5 w-3.5" />}
        />
        <KPIWidget
          label="Eval Quality (5 Lang)"
          value={latestRun ? `${latestRun.passRatePercent}%` : `${evalCases.length} cas`}
          subtext={latestRun ? `${latestRun.passedCases}/${latestRun.totalCases} passes` : 'FR / Darija / AR / EN / ES'}
          tone={latestRun && Number(latestRun.passRatePercent) >= 90 ? 'success' : 'brand'}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          onAction={() => switchTab('evaluations')}
        />
        <KPIWidget
          label="Pending Approvals"
          value={pendingApprovals}
          subtext={`${telemetry?.summary?.injectionBlockedCount ?? 0} injections bloquees`}
          tone={pendingApprovals > 0 ? 'warning' : 'success'}
          icon={<ShieldAlert className="h-3.5 w-3.5" />}
          onAction={() => switchTab('executions')}
        />
        <KPIWidget
          label="Gateway Cost"
          value={`$${Number(telemetry?.summary?.totalCostUsd ?? 0).toFixed(4)}`}
          subtext={`${telemetry?.summary?.totalTokens ?? 0} tokens`}
          icon={<Coins className="h-3.5 w-3.5" />}
          onAction={() => switchTab('gateway')}
        />
      </div>

      {/* 6 Enterprise Control Tabs */}
      <div className="enterprise-tablist" role="tablist" aria-label="Centre de Controle IA">
        {(
          [
            ['agents', `Workforce (${agents.length})`],
            ['skills', `Skills Registry (${skills.length})`],
            ['gateway', 'Model Gateway & Cost'],
            ['memory', `Memory (${memoryEntries.length}) vs Knowledge (${knowledgeDocs.length})`],
            ['evaluations', `Evaluations 5 Langues (${evalCases.length})`],
            ['executions', `Audit & Approvals (${executions.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => switchTab(id)}
            className="enterprise-tab"
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: 7-AGENT AUTONOMOUS WORKFORCE */}
      {tab === 'agents' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted">
              Chaque agent dispose d une mission, d instructions versionnees, de skills, de permissions d outils explicites, de limites d execution et de regles d escalade.
            </p>
            <div className="inline-flex rounded-control border border-edge bg-surface p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setCoreOnly(true)}
                className={`rounded px-2.5 py-1 min-h-0 font-medium ${
                  coreOnly ? 'bg-brand-subtle text-brand-subtle-ink' : 'text-muted'
                }`}
              >
                7 Core Workforce
              </button>
              <button
                type="button"
                onClick={() => setCoreOnly(false)}
                className={`rounded px-2.5 py-1 min-h-0 font-medium ${
                  !coreOnly ? 'bg-brand-subtle text-brand-subtle-ink' : 'text-muted'
                }`}
              >
                Tous les agents
              </button>
            </div>
          </div>

          <DataStateView
            loading={agentsQuery.isLoading}
            error={agentsQuery.error as Error | null}
            empty={agents.length === 0}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {agents.map((ag: any) => {
                const paused = Boolean(ag.isPaused);
                const allowedTools: string[] = Array.isArray(ag.allowedToolsJson)
                  ? ag.allowedToolsJson
                  : [];
                const deniedTools: string[] = Array.isArray(ag.deniedToolsJson)
                  ? ag.deniedToolsJson
                  : [];
                return (
                  <article
                    key={ag.id}
                    className="rounded-panel border border-edge bg-surface p-4 flex flex-col justify-between gap-3.5 hover:border-control transition-colors"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h3 className="text-[14.5px] font-semibold text-ink truncate">
                              {ag.name}
                            </h3>
                            <span className="font-mono text-[10.5px] rounded border border-edge bg-canvas px-1.5 py-0.5 text-muted">
                              v{ag.version}
                            </span>
                          </div>
                          <p className="font-mono text-[11px] text-subtle truncate">
                            {ag.slug} - {ag.modelName}
                          </p>
                        </div>
                        <StatusBadge
                          tone={paused ? 'warning' : 'success'}
                          label={paused ? 'En pause' : 'Actif'}
                        />
                      </div>

                      <p className="text-xs text-muted leading-relaxed">
                        {ag.mission || ag.responsibility}
                      </p>

                      {/* Skills & Policy Summary */}
                      <div className="space-y-1.5 text-[11px]">
                        <div className="flex flex-wrap gap-1">
                          {(ag.skillBindings || []).slice(0, 3).map((b: any) => (
                            <span
                              key={b.id}
                              className="rounded-tag border border-blue-200 bg-brand-subtle px-1.5 py-0.5 text-brand-subtle-ink font-medium"
                            >
                              {b.skill?.slug} v{b.pinnedVersion}
                            </span>
                          ))}
                        </div>
                        <p className="text-muted tabular-nums">
                          Limites: {ag.maxSteps ?? 6} steps | {(ag.timeoutMs ?? 20000) / 1000}s | Cap ${Number(ag.dailyCostCapUsd ?? 15).toFixed(0)}/j
                        </p>
                        <p className="text-subtle truncate">
                          Autorises ({allowedTools.length}): {allowedTools.slice(0, 3).join(', ')}
                          {deniedTools.length > 0 ? ` | Interdits: ${deniedTools.length}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-edge/70">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setRunDrawerAgent(ag);
                            setRunActionKey(allowedTools[0] || 'classify_intent');
                            setRunResult(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-control bg-brand hover:bg-brand-hover px-2.5 py-1.5 min-h-0 text-xs font-medium text-white"
                        >
                          <Send className="h-3 w-3" aria-hidden="true" />
                          <span>Executer</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingAgent(ag)}
                          className="inline-flex items-center gap-1 rounded-control border border-control bg-surface hover:bg-canvas px-2.5 py-1.5 min-h-0 text-xs font-medium text-ink"
                        >
                          <Settings2 className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                          <span>Instructions</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={pauseResumeMutation.isPending}
                        onClick={() =>
                          pauseResumeMutation.mutate({ id: ag.id, pause: !paused })
                        }
                        className="inline-flex items-center gap-1 rounded-control border border-edge bg-canvas hover:bg-elevated px-2 py-1.5 min-h-0 text-xs font-medium text-ink"
                      >
                        {paused ? (
                          <>
                            <Play className="h-3 w-3" aria-hidden="true" />
                            <span>Reprendre</span>
                          </>
                        ) : (
                          <>
                            <Pause className="h-3 w-3" aria-hidden="true" />
                            <span>Pause</span>
                          </>
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </DataStateView>
        </div>
      )}

      {/* TAB 2: REUSABLE VERSIONED SKILLS REGISTRY */}
      {tab === 'skills' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted">
              Registre reutilisable et versionne des competences partagees entre les agents (schemas JSON valides).
            </p>
            <button
              type="button"
              onClick={() => setCreateSkillOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3 py-1.5 text-xs font-medium text-white"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nouveau Skill</span>
            </button>
          </div>
          <DataStateView
            loading={skillsQuery.isLoading}
            error={skillsQuery.error as Error | null}
            empty={skills.length === 0}
          >
            <EnterpriseDataTable
              caption="Skills Registry versionne"
              rows={skills}
              columns={[
                {
                  key: 'name',
                  header: 'Skill',
                  sortable: true,
                  render: (s: any) => (
                    <div>
                      <p className="font-medium text-ink">{s.name}</p>
                      <p className="font-mono text-[11px] text-subtle">{s.slug}</p>
                    </div>
                  ),
                },
                {
                  key: 'category',
                  header: 'Domaine',
                  render: (s: any) => <StatusBadge tone="neutral" label={s.category} dot={false} />,
                },
                {
                  key: 'handlerKey',
                  header: 'Outil / Handler',
                  render: (s: any) => <span className="font-mono text-xs text-ink">{s.handlerKey}</span>,
                },
                {
                  key: 'activeVersion',
                  header: 'Version Active',
                  render: (s: any) => (
                    <StatusBadge tone="brand" label={`v${s.activeVersion} (${s.versions?.length ?? 1} rev.)`} />
                  ),
                },
                {
                  key: 'bindings',
                  header: 'Agents Lies',
                  render: (s: any) => (
                    <span className="text-xs text-muted">
                      {(s.agentBindings || []).map((b: any) => b.agent?.name).join(', ') || '-'}
                    </span>
                  ),
                },
                {
                  key: 'actions',
                  header: 'Action',
                  hideable: false,
                  render: (s: any) => (
                    <button
                      type="button"
                      disabled={publishSkillVersionMutation.isPending}
                      onClick={() => publishSkillVersionMutation.mutate(s.id)}
                      className="rounded-control border border-control bg-surface hover:bg-canvas px-2.5 py-1 min-h-0 text-xs font-medium text-ink"
                    >
                      Publier v{s.activeVersion + 1}
                    </button>
                  ),
                },
              ]}
            />
          </DataStateView>
        </div>
      )}

      {/* TAB 3: DYNAMIC MODEL GATEWAY & COST */}
      {tab === 'gateway' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {Object.values(gatewayPolicies?.providers || {}).map((p: any) => (
              <div
                key={p.provider}
                className="rounded-panel border border-edge bg-surface p-4 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5">
                  <Cpu className="h-4 w-4 text-brand" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-semibold text-ink">{p.provider}</p>
                    <p className="text-[11px] text-muted">
                      {p.configured ? 'Cle API configuree' : 'Mode deterministe (cle absente)'}
                    </p>
                  </div>
                </div>
                <StatusBadge
                  tone={p.state === 'ACTIVE' || p.state === 'READY' ? 'success' : 'warning'}
                  label={p.state}
                />
              </div>
            ))}
          </div>

          <section className="rounded-panel border border-edge bg-surface p-5 space-y-3">
            <h2 className="text-[15px] font-semibold text-ink">
              Politiques de Routage Dynamique par Complexite de Tache
            </h2>
            <EnterpriseDataTable
              caption="Politiques Model Gateway"
              rows={gatewayPolicies?.policies || []}
              columns={[
                {
                  key: 'taskTier',
                  header: 'Palier de Tache',
                  render: (p: any) => (
                    <div>
                      <p className="font-mono text-xs font-semibold text-ink">{p.taskTier}</p>
                      <p className="text-xs text-muted">{p.label}</p>
                    </div>
                  ),
                },
                {
                  key: 'primaryModel',
                  header: 'Modele Principal',
                  render: (p: any) => (
                    <StatusBadge
                      tone="brand"
                      label={`${p.primaryProvider} / ${p.primaryModel}`}
                    />
                  ),
                },
                {
                  key: 'fallbacks',
                  header: 'Chaine de Fallback',
                  render: (p: any) => (
                    <span className="font-mono text-xs text-muted">
                      {(Array.isArray(p.fallbackChainJson) ? p.fallbackChainJson : [])
                        .map((f: any) => `${f.provider}/${f.model}`)
                        .join(' -> ') || 'Deterministic Policy'}
                    </span>
                  ),
                },
                {
                  key: 'budget',
                  header: 'Budget Journalier',
                  render: (p: any) => (
                    <span className="tabular-nums font-medium text-ink">
                      ${Number(p.dailyBudgetUsd).toFixed(2)} / jour
                    </span>
                  ),
                },
              ]}
            />
          </section>
        </div>
      )}

      {/* TAB 4: SEPARATE CUSTOMER CONVERSATION MEMORY VS COMPANY KNOWLEDGE */}
      {tab === 'memory' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="rounded-panel border border-edge bg-surface p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-edge">
              <div>
                <h2 className="text-[15px] font-semibold text-ink inline-flex items-center gap-1.5">
                  <Brain className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span>Memoire Conversationnelle Client</span>
                </h2>
                <p className="text-xs text-muted">
                  Stockage isole par client et par langue, soumis aux politiques d acces des agents.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateMemOpen(true)}
                className="rounded-control bg-brand hover:bg-brand-hover px-2.5 py-1.5 min-h-0 text-xs font-medium text-white shrink-0"
              >
                + Ajouter Fait
              </button>
            </div>
            {memoryEntries.length === 0 ? (
              <EmptyState
                title="Aucune entree memoire client"
                description="Les faits extraits des echanges Outlook/WhatsApp sont enregistres ici separement de la base de connaissances entreprise."
                actionLabel="+ Enregistrer une memoire"
                onAction={() => setCreateMemOpen(true)}
              />
            ) : (
              <ul className="space-y-2 m-0 p-0 list-none">
                {memoryEntries.slice(0, 12).map((m: any) => (
                  <li
                    key={m.id}
                    className="rounded-control border border-edge bg-canvas/50 p-3 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge tone="info" label={m.language} dot={false} />
                        <StatusBadge tone="neutral" label={m.channel} dot={false} />
                      </div>
                      <span className="text-[11px] text-subtle">
                        {m.createdByAgent || 'human'}
                      </span>
                    </div>
                    <p className="text-ink leading-relaxed">{m.summary}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-panel border border-edge bg-surface p-5 space-y-3">
            <div className="pb-2 border-b border-edge">
              <h2 className="text-[15px] font-semibold text-ink">
                Base de Connaissances Entreprise (RAG Verifie)
              </h2>
              <p className="text-xs text-muted">
                Politiques officielles INNOV MAROC strictement separees de la memoire client.
              </p>
            </div>
            <ul className="space-y-2 m-0 p-0 list-none">
              {knowledgeDocs.map((k: any) => (
                <li
                  key={k.id}
                  className="rounded-control border border-edge bg-canvas/50 p-3 space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{k.title}</span>
                    <StatusBadge tone="success" label={k.section} dot={false} />
                  </div>
                  <p className="text-muted line-clamp-2">{k.content}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {/* TAB 5: 5-LANGUAGE & SECURITY AI EVALUATIONS */}
      {tab === 'evaluations' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-edge bg-surface p-4">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">
                Suite d Evaluation Multilingue (FR, Darija, AR, EN, ES) & Securite
              </h2>
              <p className="text-xs text-muted">
                Verifie la detection des 5 langues, le routage superviseur, le blocage prompt injection et le gating financier.
              </p>
            </div>
            <button
              type="button"
              disabled={runEvalSuiteMutation.isPending}
              onClick={() => runEvalSuiteMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-3.5 py-2 text-xs font-medium text-white"
            >
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {runEvalSuiteMutation.isPending ? 'Execution...' : 'Executer Suite Complete'}
              </span>
            </button>
          </div>

          {latestRun && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {Object.entries(latestRun.languageBreakdown || {}).map(([lang, stats]: [string, any]) => (
                <div
                  key={lang}
                  className="rounded-panel border border-edge bg-surface p-3.5 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-ink">{lang}</span>
                    <StatusBadge
                      tone={stats.failed === 0 ? 'success' : 'danger'}
                      label={`${stats.passed}/${stats.total}`}
                    />
                  </div>
                  <p className="text-[11px] text-muted">
                    {stats.failed === 0 ? '100% conforme' : `${stats.failed} echec(s)`}
                  </p>
                </div>
              ))}
            </div>
          )}

          <EnterpriseDataTable
            caption="Jeu de tests d evaluation IA"
            rows={evalCases}
            columns={[
              {
                key: 'code',
                header: 'Code Test',
                sortable: true,
                render: (c: any) => <span className="font-mono text-xs font-medium">{c.code}</span>,
              },
              {
                key: 'language',
                header: 'Langue',
                sortable: true,
                render: (c: any) => <StatusBadge tone="info" label={c.language} dot={false} />,
              },
              {
                key: 'agentSlug',
                header: 'Agent Cible',
                render: (c: any) => <span className="font-mono text-xs text-muted">{c.agentSlug}</span>,
              },
              {
                key: 'category',
                header: 'Categorie',
                render: (c: any) => <StatusBadge tone="neutral" label={c.category} dot={false} />,
              },
              {
                key: 'inputText',
                header: 'Scenario',
                render: (c: any) => <span className="text-xs text-ink">{c.inputText}</span>,
              },
            ]}
          />
        </div>
      )}

      {/* TAB 6: EXECUTIONS, APPROVALS & AUDIT TRAIL */}
      {tab === 'executions' && (
        <DataStateView
          loading={executionsQuery.isLoading}
          error={executionsQuery.error as Error | null}
          empty={executions.length === 0}
        >
          <EnterpriseDataTable
            caption="Journal d audit des executions IA"
            rows={executions}
            columns={[
              {
                key: 'agent',
                header: 'Agent & Routage',
                render: (e: any) => (
                  <div>
                    <p className="font-medium text-ink">{e.agent?.name || 'Workforce'}</p>
                    <p className="font-mono text-[11px] text-subtle">
                      {e.providerUsed || 'POLICY'} / {e.modelUsed || 'deterministic'} ({e.routingTier || 'BALANCED'})
                    </p>
                  </div>
                ),
              },
              {
                key: 'policyVerdict',
                header: 'Verdict Politique',
                render: (e: any) => (
                  <StatusBadge
                    tone={
                      e.injectionFlagged || e.policyVerdict === 'BLOCK_SECURITY'
                        ? 'danger'
                        : e.approvalStatus === 'PENDING_APPROVAL'
                          ? 'warning'
                          : 'success'
                    }
                    label={
                      e.injectionFlagged
                        ? 'INJECTION BLOQUEE'
                        : e.approvalStatus === 'PENDING_APPROVAL'
                          ? 'A APPROUVER'
                          : e.policyVerdict || e.status
                    }
                  />
                ),
              },
              {
                key: 'metrics',
                header: 'Latence & Cout',
                render: (e: any) => (
                  <span className="text-xs text-muted tabular-nums">
                    {e.latencyMs ?? 0} ms | ${Number(e.estimatedCostUsd ?? 0).toFixed(4)}
                  </span>
                ),
              },
              {
                key: 'review',
                header: 'Validation',
                hideable: false,
                render: (e: any) =>
                  e.approvalStatus === 'PENDING_APPROVAL' ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          reviewExecutionMutation.mutate({ id: e.id, approve: true })
                        }
                        className="inline-flex items-center gap-1 rounded-control bg-brand hover:bg-brand-hover px-2.5 py-1 min-h-0 text-xs font-medium text-white"
                      >
                        <Check className="h-3 w-3" aria-hidden="true" />
                        <span>Approuver</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          reviewExecutionMutation.mutate({ id: e.id, approve: false })
                        }
                        className="inline-flex items-center gap-1 rounded-control border border-control bg-surface px-2.5 py-1 min-h-0 text-xs font-medium text-ink"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                        <span>Rejeter</span>
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-subtle">{e.approvalStatus || 'Verified'}</span>
                  ),
              },
            ]}
          />
        </DataStateView>
      )}

      {/* SideDrawer: Run Autonomous Workforce Action */}
      <SideDrawer
        open={Boolean(runDrawerAgent)}
        onClose={() => setRunDrawerAgent(null)}
        title={runDrawerAgent ? `Executer: ${runDrawerAgent.name}` : 'Executer Agent'}
        subtitle="Validation schema -> Protection injection -> Politique d autonomie -> Execution verifiee -> Audit"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            executeActionMutation.mutate();
          }}
          className="space-y-3.5"
        >
          <div className="space-y-1">
            <label className="text-xs font-medium text-ink">Action / Outil</label>
            <select
              value={runActionKey}
              onChange={(e) => setRunActionKey(e.target.value)}
              className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="classify_intent">classify_intent (Routine approuvee)</option>
              <option value="route_agent">route_agent (Routage Superviseur)</option>
              <option value="recommend_training">recommend_training (Catalogue verifie)</option>
              <option value="score_lead">score_lead (Qualification B2B)</option>
              <option value="generate_executive_brief">generate_executive_brief (Synthese CEO)</option>
              <option value="create_internal_task">create_internal_task (Tache autonome)</option>
              <option value="write_customer_memory">write_customer_memory (Memoire client)</option>
              <option value="issue_refund">issue_refund (Sensible : Approbation requise)</option>
              <option value="execute_payment">execute_payment (Sensible : Approbation requise)</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-ink">Message / Requete (FR, Darija, AR, EN, ES)</label>
            <textarea
              rows={4}
              value={runInputText}
              onChange={(e) => setRunInputText(e.target.value)}
              className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={executeActionMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-control bg-brand hover:bg-brand-hover px-4 py-2 text-xs font-medium text-white"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{executeActionMutation.isPending ? 'Execution...' : 'Executer'}</span>
            </button>
          </div>
        </form>

        {runResult && (
          <div className="mt-4 rounded-panel border border-edge bg-canvas p-4 space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                tone={
                  runResult.blocked
                    ? 'danger'
                    : runResult.requiresApproval
                      ? 'warning'
                      : 'success'
                }
                label={runResult.policyVerdict}
              />
              <StatusBadge tone="info" label={runResult.detectedLanguage} dot={false} />
              {runResult.providerUsed && (
                <span className="font-mono text-[11px] text-muted">
                  {runResult.providerUsed}
                </span>
              )}
            </div>
            <pre className="whitespace-pre-wrap font-mono text-[11px] text-ink overflow-x-auto m-0">
              {JSON.stringify(runResult, null, 2)}
            </pre>
          </div>
        )}
      </SideDrawer>

      {/* SideDrawer: Publish Versioned Agent Instructions */}
      <SideDrawer
        open={Boolean(editingAgent)}
        onClose={() => setEditingAgent(null)}
        title={editingAgent ? `Instructions v${editingAgent.version}: ${editingAgent.name}` : 'Instructions'}
        subtitle="Publie une version immuable tracee dans ai_agent_instruction_versions"
      >
        {editingAgent && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              publishInstructionsMutation.mutate();
            }}
            className="space-y-3.5"
          >
            <div className="space-y-1">
              <label className="text-xs font-medium text-ink">Notes de version</label>
              <input
                value={changeNotes}
                onChange={(e) => setChangeNotes(e.target.value)}
                placeholder="Ex: Renforcement regles CSF/OFPPT en espagnol"
                className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-ink">System Prompt (v{editingAgent.version + 1})</label>
              <textarea
                rows={8}
                value={editingAgent.systemPrompt || ''}
                onChange={(e) =>
                  setEditingAgent({ ...editingAgent, systemPrompt: e.target.value })
                }
                className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-edge">
              <button
                type="button"
                onClick={() => setEditingAgent(null)}
                className="rounded-control border border-control px-3 py-1.5 text-xs font-medium"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={publishInstructionsMutation.isPending}
                className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white"
              >
                Publier v{editingAgent.version + 1}
              </button>
            </div>
          </form>
        )}
      </SideDrawer>

      {/* SideDrawer: Create Skill */}
      <SideDrawer
        open={createSkillOpen}
        onClose={() => setCreateSkillOpen(false)}
        title="Enregistrer un Skill dans le Registry"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createSkillMutation.mutate();
          }}
          className="space-y-3"
        >
          <input
            required
            placeholder="slug-du-skill"
            value={skillForm.slug}
            onChange={(e) => setSkillForm({ ...skillForm, slug: e.target.value })}
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs font-mono"
          />
          <input
            required
            placeholder="Nom du skill"
            value={skillForm.name}
            onChange={(e) => setSkillForm({ ...skillForm, name: e.target.value })}
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <input
            required
            placeholder="handlerKey (ex: classify_intent)"
            value={skillForm.handlerKey}
            onChange={(e) => setSkillForm({ ...skillForm, handlerKey: e.target.value })}
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs font-mono"
          />
          <textarea
            required
            rows={3}
            placeholder="Description et perimetre du skill"
            value={skillForm.description}
            onChange={(e) => setSkillForm({ ...skillForm, description: e.target.value })}
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-edge">
            <button
              type="button"
              onClick={() => setCreateSkillOpen(false)}
              className="rounded-control border border-control px-3 py-1.5 text-xs"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={createSkillMutation.isPending}
              className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white"
            >
              Creer Skill v1
            </button>
          </div>
        </form>
      </SideDrawer>

      {/* SideDrawer: Record Customer Memory */}
      <SideDrawer
        open={createMemOpen}
        onClose={() => setCreateMemOpen(false)}
        title="Enregistrer un fait en Memoire Client"
        subtitle="Langue detectee automatiquement parmi FR, Darija, AR, EN, ES"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            recordMemoryMutation.mutate();
          }}
          className="space-y-3"
        >
          <select
            value={memForm.channel}
            onChange={(e) => setMemForm({ ...memForm, channel: e.target.value })}
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          >
            <option value="WHATSAPP">WhatsApp</option>
            <option value="OUTLOOK">Outlook</option>
            <option value="CRM">CRM</option>
            <option value="PORTAL">Portail Client</option>
          </select>
          <textarea
            required
            rows={4}
            placeholder="Resume factuel de la preference ou contrainte client..."
            value={memForm.summary}
            onChange={(e) => setMemForm({ ...memForm, summary: e.target.value })}
            className="w-full rounded-control border border-control bg-surface px-3 py-2 text-xs"
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-edge">
            <button
              type="button"
              onClick={() => setCreateMemOpen(false)}
              className="rounded-control border border-control px-3 py-1.5 text-xs"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={recordMemoryMutation.isPending}
              className="rounded-control bg-brand hover:bg-brand-hover px-3.5 py-1.5 text-xs font-medium text-white"
            >
              Enregistrer
            </button>
          </div>
        </form>
      </SideDrawer>
    </div>
  );
}
