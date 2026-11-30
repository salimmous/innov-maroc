'use client';

import React, { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  DataStateView,
  EnterpriseDataTable,
  KpiMetricCard,
  ModalDialog,
  PageHeader,
  StatusTag,
} from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/overlays';

type SettingsTab = 'integrations' | 'security' | 'privacy' | 'backups' | 'audit';

export default function SettingsAdministrationPage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, refreshProfile, hasPermission } = useAuth();
  const canReadIntegrations = hasPermission('integrations:read');
  const canManageSettings = hasPermission('settings:manage');
  const canManagePrivacy = hasPermission('privacy:manage');

  const paramTab = searchParams.get('tab') as SettingsTab | null;
  const defaultTab: SettingsTab = canReadIntegrations ? 'integrations' : 'security';
  const [tab, setTab] = useState<SettingsTab>(
    paramTab && ['integrations', 'security', 'privacy', 'backups', 'audit'].includes(paramTab)
      ? paramTab
      : defaultTab,
  );

  useEffect(() => {
    if (
      paramTab &&
      ['integrations', 'security', 'privacy', 'backups', 'audit'].includes(paramTab) &&
      paramTab !== tab
    ) {
      setTab(paramTab);
    }
  }, [paramTab, tab]);

  const switchTab = (next: SettingsTab) => {
    setTab(next);
    router.replace(`/settings?tab=${next}`, { scroll: false });
  };

  const [configAdapter, setConfigAdapter] = useState<any | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [mfaSetupData, setMfaSetupData] = useState<{ secret: string; otpauthUri: string } | null>(
    null,
  );
  const [mfaCode, setMfaCode] = useState('');
  const [disableMfaCode, setDisableMfaCode] = useState('');
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' });
  const [feedback, setFeedback] = useState<string | null>(null);
  const [exportEmail, setExportEmail] = useState('');
  const [erasureEmail, setErasureEmail] = useState('');
  const [erasureReason, setErasureReason] = useState('Demande officielle Loi 09-08 CNDP');
  const [confirmErasure, setConfirmErasure] = useState<{
    id: string;
    reference: string;
    email: string;
  } | null>(null);

  const integrationsQuery = useQuery({
    queryKey: ['settings-integrations'],
    queryFn: () => apiFetch<any[]>('/integrations'),
    enabled: Boolean(user && canReadIntegrations),
  });

  const outboxQuery = useQuery({
    queryKey: ['settings-outbox'],
    queryFn: () => apiFetch<any>('/integrations/outbox'),
    enabled: tab === 'integrations' && Boolean(user && canReadIntegrations),
  });

  const dispatchOutboxMutation = useMutation({
    mutationFn: () => apiFetch<any>('/integrations/outbox/dispatch', { method: 'POST' }),
    onSuccess: (res) => {
      setFeedback(
        `Outbox dispatch execute : ${res.data.delivered} delivres, ${res.data.retrying} en reessai, ${res.data.deferredUnconfigured} en attente de configuration webhook.`,
      );
      queryClient.invalidateQueries({ queryKey: ['settings-outbox'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const replayOutboxMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/integrations/outbox/${id}/replay`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback('Evenement Outbox remis en file PENDING pour rejeu.');
      queryClient.invalidateQueries({ queryKey: ['settings-outbox'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const backupsQuery = useQuery({
    queryKey: ['settings-backups'],
    queryFn: () => apiFetch<any[]>('/settings/backups'),
    enabled: tab === 'backups' && Boolean(user && canManageSettings),
  });

  const queuesQuery = useQuery({
    queryKey: ['settings-queues'],
    queryFn: () => apiFetch<any>('/settings/queues'),
    enabled: tab === 'backups' && Boolean(user && canManageSettings),
  });

  const replayQueueJobMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/settings/queues/${id}/replay`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback('Job Dead-Letter remis en file d execution.');
      queryClient.invalidateQueries({ queryKey: ['settings-queues'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const auditQuery = useQuery({
    queryKey: ['settings-audit'],
    queryFn: () => apiFetch<any[]>('/settings/audit-logs'),
    enabled: tab === 'audit' && Boolean(user && canManageSettings),
  });

  const privacyRequestsQuery = useQuery({
    queryKey: ['settings-privacy-requests'],
    queryFn: () => apiFetch<any[]>('/settings/privacy/requests'),
    enabled: tab === 'privacy' && Boolean(user && canManagePrivacy),
  });

  const exportPrivacyMutation = useMutation({
    mutationFn: () =>
      apiFetch<any>('/settings/privacy/export', {
        method: 'POST',
        body: JSON.stringify({ email: exportEmail, regulation: 'MOROCCO_LAW_09_08' }),
      }),
    onSuccess: (res) => {
      const ref = res.data?.request?.reference || 'portability';
      try {
        const blob = new Blob([JSON.stringify(res.data, null, 2)], {
          type: 'application/json',
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `innov-maroc-loi0908-${ref}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      } catch {
        // Ignore blob download restrictions in headless environments
      }
      setExportEmail('');
      setFeedback(
        `Archive de portabilite Loi 09-08 generee et telechargee (${ref}) et tracee dans AuditLog.`,
      );
      queryClient.invalidateQueries({ queryKey: ['settings-privacy-requests'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const createErasureMutation = useMutation({
    mutationFn: () =>
      apiFetch('/settings/privacy/erasure-requests', {
        method: 'POST',
        body: JSON.stringify({
          email: erasureEmail,
          reason: erasureReason,
          regulation: 'MOROCCO_LAW_09_08',
        }),
      }),
    onSuccess: (res) => {
      setErasureEmail('');
      setFeedback(`Demande d effacement ${res.data.reference} ouverte en attente de validation.`);
      queryClient.invalidateQueries({ queryKey: ['settings-privacy-requests'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const executeErasureMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/settings/privacy/erasure-requests/${id}/execute`, { method: 'POST' }),
    onSuccess: () => {
      setFeedback(
        'Pseudonymisation Loi 09-08 executee (pieces comptables fiscales conservees conformement a la loi).',
      );
      queryClient.invalidateQueries({ queryKey: ['settings-privacy-requests'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const verifyBackupMutation = useMutation({
    mutationFn: (filename: string) =>
      apiFetch(`/settings/backups/${encodeURIComponent(filename)}/verify`, { method: 'POST' }),
    onSuccess: (res) => {
      setFeedback(
        `Archive ${res.data.filename} verifiee (${res.data.sizeBytes} octets, integrite JSON valide).`,
      );
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const configureAdapterMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/integrations/${configAdapter.adapterKey}/configure`, {
        method: 'POST',
        body: JSON.stringify({
          credentials: { apiKeyOrSecret: apiKeyInput },
        }),
      }),
    onSuccess: () => {
      setConfigAdapter(null);
      setApiKeyInput('');
      setFeedback('Identifiants chiffres en AES-256-GCM et enregistres cote serveur.');
      queryClient.invalidateQueries({ queryKey: ['settings-integrations'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const createBackupMutation = useMutation({
    mutationFn: () => apiFetch('/settings/backups', { method: 'POST' }),
    onSuccess: (res) => {
      setFeedback(`Sauvegarde ${res.data.filename} creee (${res.data.sizeBytes} octets).`);
      queryClient.invalidateQueries({ queryKey: ['settings-backups'] });
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const setupMfaMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ secret: string; otpauthUri: string }>('/auth/mfa/setup', {
        method: 'POST',
      }),
    onSuccess: (res) => setMfaSetupData(res.data),
    onError: (err) => setFeedback((err as Error).message),
  });

  const enableMfaMutation = useMutation({
    mutationFn: () =>
      apiFetch('/auth/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: mfaCode }),
      }),
    onSuccess: async () => {
      setMfaSetupData(null);
      setMfaCode('');
      setFeedback('Authentification MFA TOTP activee sur votre compte.');
      await refreshProfile();
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const disableMfaMutation = useMutation({
    mutationFn: () =>
      apiFetch('/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({ code: disableMfaCode }),
      }),
    onSuccess: async () => {
      setDisableMfaCode('');
      setFeedback('Authentification MFA TOTP desactivee sur votre compte.');
      await refreshProfile();
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const changePasswordMutation = useMutation({
    mutationFn: () =>
      apiFetch('/auth/password/change', {
        method: 'POST',
        body: JSON.stringify(pwForm),
      }),
    onSuccess: () => {
      setPwForm({ currentPassword: '', newPassword: '' });
      setFeedback('Mot de passe modifie et sessions precedentes revoquees.');
    },
    onError: (err) => setFeedback((err as Error).message),
  });

  const integrations = integrationsQuery.data?.data || [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Settings & Administration"
        description="Groupe INNOV MAROC | RC 201549 | ICE 000217736000007 | Securite 2FA, connecteurs API, sauvegardes, conformite Loi 09-08 et journal d audit."
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiMetricCard
          label="Connecteurs Externes"
          value={`${integrations.length} adaptateurs`}
          subtext="Graph, WhatsApp, Meta, SMTP"
          onAction={() => switchTab('integrations')}
        />
        <KpiMetricCard
          label="Securite Compte"
          value={user?.mfaEnabled ? 'MFA Activee' : 'Standard JWT'}
          subtext="TOTP RFC 6238"
          tone={user?.mfaEnabled ? 'ok' : 'neutral'}
          onAction={() => switchTab('security')}
        />
        <KpiMetricCard
          label="Chiffrement Secrets"
          value="AES-256-GCM"
          subtext="Cles masquees en audit"
          tone="ok"
        />
        <KpiMetricCard
          label="Tracabilite"
          value="Audit Integral"
          subtext="Mutations API tracees"
          onAction={() => switchTab('audit')}
        />
      </div>

      {feedback && (
        <div
          role="status"
          className="rounded-panel border border-edge bg-surface px-4 py-2.5 text-xs text-ink flex justify-between items-center"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-muted underline min-h-0 py-0.5"
          >
            Fermer
          </button>
        </div>
      )}

      <div className="enterprise-tablist" role="tablist" aria-label="Sections Administration">
        {(
          [
            ...(canReadIntegrations
              ? ([['integrations', 'Integrations & Outbox (7)']] as const)
              : []),
            ['security', 'Settings, MFA & Conformite'],
            ...(canManagePrivacy
              ? ([['privacy', 'Loi 09-08 & RGPD (Portabilite / Oubli)']] as const)
              : []),
            ...(canManageSettings
              ? ([
                  ['backups', 'Sauvegardes & Files Background'],
                  ['audit', 'Audit Logs Securite'],
                ] as const)
              : []),
          ] as ReadonlyArray<readonly [SettingsTab, string]>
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

      {tab === 'integrations' && (
        <DataStateView
          loading={integrationsQuery.isLoading}
          error={integrationsQuery.error as Error | null}
          empty={integrations.length === 0}
        >
          <EnterpriseDataTable
            caption="Connecteurs et integrations externes"
            rows={integrations}
            columns={[
              {
                key: 'displayName',
                header: 'Connecteur',
                sortable: true,
                render: (it: any) => (
                  <div className="text-xs">
                    <div className="font-semibold text-ink">{it.displayName}</div>
                    <div className="font-mono text-muted">{it.adapterKey}</div>
                  </div>
                ),
              },
              {
                key: 'statusDetails',
                header: 'Diagnostic',
                render: (it: any) => (
                  <span className="text-xs text-muted">{it.statusDetails}</span>
                ),
              },
              {
                key: 'events',
                header: 'Evenements',
                render: (it: any) => (
                  <span className="font-mono text-xs text-ink">
                    {it._count?.events ?? 0}
                  </span>
                ),
              },
              {
                key: 'connectionState',
                header: 'Etat Connexion',
                sortable: true,
                render: (it: any) => (
                  <StatusTag
                    tone={
                      it.connectionState === 'CONNECTED'
                        ? 'ok'
                        : it.connectionState === 'SYNCHRONIZATION_ERROR'
                          ? 'err'
                          : 'warn'
                    }
                    label={it.connectionState}
                  />
                ),
              },
              {
                key: 'config',
                header: 'Action',
                hideable: false,
                render: (it: any) => (
                  <button
                    type="button"
                    onClick={() => setConfigAdapter(it)}
                    className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                  >
                    Configurer Cles
                  </button>
                ),
              },
            ]}
          />

          {/* Transactional Outbox & Native Event Dispatcher Monitor */}
          <section className="mt-5 rounded-panel border border-edge bg-surface p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-3">
              <div>
                <h2 className="text-[15px] font-semibold text-ink">
                  Transactional Outbox & Native Event Dispatcher
                </h2>
                <p className="text-xs text-muted">
                  Livraison fiable avec cle d idempotence, signature HMAC-SHA256, backoff exponentiel et file Dead-Letter (PostgreSQL reste la source de verite CRM).
                </p>
              </div>
              <button
                type="button"
                disabled={dispatchOutboxMutation.isPending}
                onClick={() => dispatchOutboxMutation.mutate()}
                className="rounded-control bg-brand hover:bg-brand-hover px-3 py-1.5 text-xs font-medium text-white"
              >
                {dispatchOutboxMutation.isPending ? 'Dispatch...' : 'Dispatcher Outbox'}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              {(['PENDING', 'DELIVERED', 'FAILED', 'DEAD_LETTER'] as const).map((st) => (
                <div key={st} className="rounded-control border border-edge bg-canvas/60 p-3">
                  <p className="text-muted">{st}</p>
                  <p className="text-lg font-semibold text-ink tabular-nums">
                    {outboxQuery.data?.data?.counts?.[st] ?? 0}
                  </p>
                </div>
              ))}
            </div>

            {(outboxQuery.data?.data?.events || []).length > 0 && (
              <EnterpriseDataTable
                caption="Evenements Transactional Outbox"
                rows={outboxQuery.data?.data?.events || []}
                columns={[
                  {
                    key: 'eventType',
                    header: 'Evenement',
                    render: (ev: any) => (
                      <div>
                        <p className="font-mono text-xs font-semibold text-ink">{ev.eventType}</p>
                        <p className="font-mono text-[11px] text-subtle">{ev.idempotencyKey}</p>
                      </div>
                    ),
                  },
                  {
                    key: 'destination',
                    header: 'Destination',
                    render: (ev: any) => <span className="text-xs text-muted">{ev.destination}</span>,
                  },
                  {
                    key: 'status',
                    header: 'Statut',
                    render: (ev: any) => (
                      <StatusTag
                        tone={
                          ev.status === 'DELIVERED'
                            ? 'ok'
                            : ev.status === 'DEAD_LETTER' || ev.status === 'FAILED'
                              ? 'err'
                              : 'warn'
                        }
                        label={`${ev.status} (${ev.retryCount}/${ev.maxRetries})`}
                      />
                    ),
                  },
                  {
                    key: 'lastError',
                    header: 'Diagnostic',
                    render: (ev: any) => (
                      <span className="text-xs text-muted">{ev.lastError || '-'}</span>
                    ),
                  },
                  {
                    key: 'replay',
                    header: 'Action',
                    hideable: false,
                    render: (ev: any) =>
                      ev.status === 'DEAD_LETTER' || ev.status === 'FAILED' ? (
                        <button
                          type="button"
                          onClick={() => replayOutboxMutation.mutate(ev.id)}
                          className="rounded-control border border-control bg-surface hover:bg-canvas px-2.5 py-1 min-h-0 text-xs font-medium text-ink"
                        >
                          Rejouer
                        </button>
                      ) : (
                        <span className="text-xs text-subtle">-</span>
                      ),
                  },
                ]}
              />
            )}
          </section>
        </DataStateView>
      )}

      {tab === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="rounded-panel border border-edge bg-surface p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-ink">
              Systeme Visuel & Conformite Reglementaire Maroc
            </h2>
            <p className="text-muted leading-relaxed">
              Interface configuree en <strong className="text-ink">Premium White Enterprise Design System</strong> (fond clair haute lisibilite, typographie Inter, chiffres tabulaires et support natif High-Contrast / Forced Colors).
            </p>
            <div className="rounded-control border border-edge bg-canvas p-3 space-y-1">
              <p className="font-semibold text-ink">Conformite CNDP Loi 09-08 :</p>
              <p className="text-muted">
                Anonymisation automatique des donnees personnelles sensibles vers les LLM externes, filtrage opt-in marketing strict et redaction systematique des secrets dans les journaux d audit.
              </p>
            </div>
          </section>

          <section className="rounded-panel border border-edge bg-surface p-5 space-y-3">
            <h2 className="text-sm font-semibold text-ink">
              Double Authentification TOTP (MFA RFC 6238)
            </h2>
            <p className="text-xs text-muted">
              Compte ({user?.email}) :{' '}
              <strong className="text-ink">
                {user?.mfaEnabled ? 'MFA Activee' : 'MFA Non activee'}
              </strong>
            </p>
            {!user?.mfaEnabled && !mfaSetupData && (
              <button
                type="button"
                onClick={() => setupMfaMutation.mutate()}
                className="rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
              >
                Generer une Cle TOTP MFA
              </button>
            )}
            {mfaSetupData && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  enableMfaMutation.mutate();
                }}
                className="space-y-3"
              >
                <p className="text-xs text-ink">
                  Cle Base32 :{' '}
                  <code className="font-mono font-semibold">{mfaSetupData.secret}</code>
                </p>
                <div className="flex flex-col gap-1">
                  <label htmlFor="mfa-verify" className="text-xs font-medium text-ink">
                    Code a 6 chiffres de votre application d authentification
                  </label>
                  <input
                    id="mfa-verify"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    required
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="000000"
                    className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-sm text-ink"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
                >
                  Activer MFA
                </button>
              </form>
            )}
            {user?.mfaEnabled && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  disableMfaMutation.mutate();
                }}
                className="space-y-3 border-t border-edge pt-3"
              >
                <div className="flex flex-col gap-1">
                  <label htmlFor="mfa-disable" className="text-xs font-medium text-ink">
                    Desactiver MFA (code TOTP a 6 chiffres requis)
                  </label>
                  <input
                    id="mfa-disable"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    required
                    value={disableMfaCode}
                    onChange={(e) => setDisableMfaCode(e.target.value)}
                    placeholder="000000"
                    className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-sm text-ink"
                  />
                </div>
                <button
                  type="submit"
                  disabled={disableMfaMutation.isPending}
                  className="rounded-control border border-control bg-surface px-4 py-2 text-xs font-semibold text-status-err hover:bg-canvas"
                >
                  Desactiver Double Authentification
                </button>
              </form>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                changePasswordMutation.mutate();
              }}
              className="space-y-2.5 border-t border-edge pt-4 mt-4"
            >
              <h3 className="text-xs font-semibold text-ink">Changer le mot de passe</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="password"
                  required
                  minLength={8}
                  aria-label="Mot de passe actuel"
                  placeholder="Mot de passe actuel"
                  value={pwForm.currentPassword}
                  onChange={(e) =>
                    setPwForm({ ...pwForm, currentPassword: e.target.value })
                  }
                  className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs text-ink"
                />
                <input
                  type="password"
                  required
                  minLength={10}
                  aria-label="Nouveau mot de passe (min 10 car.)"
                  placeholder="Nouveau mot de passe (10+ car.)"
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                  className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs text-ink"
                />
              </div>
              <button
                type="submit"
                disabled={changePasswordMutation.isPending}
                className="rounded-control border border-control bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink hover:bg-elevated"
              >
                Mettre a jour le mot de passe
              </button>
            </form>
          </section>
        </div>
      )}

      {tab === 'backups' && (
        <div className="space-y-4">
          <section className="rounded-panel border border-edge bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Snapshots PostgreSQL & Files de Traitement
              </h2>
              <p className="text-xs text-muted">
                Mode file : {queuesQuery.data?.data?.mode || '...'} | Dead-Letter :{' '}
                {queuesQuery.data?.data?.deadLetters?.length ?? 0}
              </p>
            </div>
            <button
              type="button"
              onClick={() => createBackupMutation.mutate()}
              disabled={createBackupMutation.isPending}
              className="rounded-control bg-brand px-3.5 py-2 text-xs font-semibold text-brand-ink"
            >
              Creer une Sauvegarde Maintenant
            </button>
          </section>

          {(queuesQuery.data?.data?.deadLetters || []).length > 0 && (
            <EnterpriseDataTable
              caption="Jobs Dead-Letter en file d attente"
              rows={queuesQuery.data?.data?.deadLetters || []}
              columns={[
                {
                  key: 'jobType',
                  header: 'Type Job',
                  render: (job: any) => (
                    <span className="font-mono text-xs font-semibold text-ink">
                      {job.jobType || job.queueName || 'BACKGROUND_JOB'}
                    </span>
                  ),
                },
                {
                  key: 'errorMessage',
                  header: 'Derniere Erreur',
                  render: (job: any) => (
                    <span className="text-xs text-muted">{job.lastError || job.errorMessage || '-'}</span>
                  ),
                },
                {
                  key: 'actions',
                  header: 'Action',
                  hideable: false,
                  render: (job: any) => (
                    <button
                      type="button"
                      disabled={replayQueueJobMutation.isPending}
                      onClick={() => replayQueueJobMutation.mutate(job.id)}
                      className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                    >
                      Rejouer Job
                    </button>
                  ),
                },
              ]}
            />
          )}

          <DataStateView
            loading={backupsQuery.isLoading}
            error={backupsQuery.error as Error | null}
            empty={(backupsQuery.data?.data || []).length === 0}
            emptyTitle="Aucune archive de sauvegarde"
            emptyDescription="Lancez une sauvegarde manuelle pour generer une archive JSON verifiee."
          >
            <EnterpriseDataTable
              caption="Archives de sauvegarde"
              rows={(backupsQuery.data?.data || []).map((b: any) => ({
                ...b,
                id: b.filename,
              }))}
              columns={[
                {
                  key: 'filename',
                  header: 'Fichier Archive',
                  sortable: true,
                  render: (bk: any) => (
                    <span className="font-mono text-xs font-semibold text-ink">
                      {bk.filename}
                    </span>
                  ),
                },
                {
                  key: 'sizeBytes',
                  header: 'Taille',
                  sortable: true,
                  sortType: 'number',
                  render: (bk: any) => (
                    <span className="font-mono text-xs text-ink">
                      {Math.ceil(bk.sizeBytes / 1024)} Ko
                    </span>
                  ),
                },
                {
                  key: 'createdAt',
                  header: 'Date Creation',
                  sortable: true,
                  render: (bk: any) => (
                    <span className="font-mono text-xs text-muted">
                      {new Date(bk.createdAt).toLocaleString('fr-MA')}
                    </span>
                  ),
                },
                {
                  key: 'verify',
                  header: 'Integrite',
                  hideable: false,
                  render: (bk: any) => (
                    <button
                      type="button"
                      onClick={() => verifyBackupMutation.mutate(bk.filename)}
                      className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-elevated"
                    >
                      Verifier Archive
                    </button>
                  ),
                },
              ]}
            />
          </DataStateView>
        </div>
      )}

      {tab === 'privacy' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                exportPrivacyMutation.mutate();
              }}
              className="rounded-panel border border-edge bg-surface p-5 space-y-3"
            >
              <h2 className="text-sm font-semibold text-ink">
                Export de Portabilite des Donnees (Loi 09-08 / RGPD)
              </h2>
              <div className="flex flex-col gap-1">
                <label htmlFor="priv-exp-email" className="text-xs font-medium text-ink">
                  Email de la personne concernee
                </label>
                <input
                  id="priv-exp-email"
                  type="email"
                  required
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={exportEmail}
                  onChange={(e) => setExportEmail(e.target.value)}
                  placeholder="contact@client.ma"
                  className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
                />
              </div>
              <button
                type="submit"
                disabled={exportPrivacyMutation.isPending}
                className="rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
              >
                Generer et Telecharger Archive JSON
              </button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                createErasureMutation.mutate();
              }}
              className="rounded-panel border border-edge bg-surface p-5 space-y-3"
            >
              <h2 className="text-sm font-semibold text-ink">
                Demande d Effacement / Pseudonymisation (Droit a l Oubli)
              </h2>
              <div className="flex flex-col gap-1">
                <label htmlFor="priv-era-email" className="text-xs font-medium text-ink">
                  Email a anonymiser
                </label>
                <input
                  id="priv-era-email"
                  type="email"
                  required
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={erasureEmail}
                  onChange={(e) => setErasureEmail(e.target.value)}
                  placeholder="contact@client.ma"
                  className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="priv-era-reason" className="text-xs font-medium text-ink">
                  Motif reglementaire
                </label>
                <input
                  id="priv-era-reason"
                  required
                  value={erasureReason}
                  onChange={(e) => setErasureReason(e.target.value)}
                  className="rounded-control border border-control bg-canvas px-3 py-1.5 text-xs text-ink"
                />
              </div>
              <button
                type="submit"
                disabled={createErasureMutation.isPending}
                className="rounded-control border border-control bg-surface px-4 py-2 text-xs font-semibold text-ink hover:bg-elevated"
              >
                Ouvrir Dossier d Effacement
              </button>
            </form>
          </div>

          <DataStateView
            loading={privacyRequestsQuery.isLoading}
            error={privacyRequestsQuery.error as Error | null}
            empty={(privacyRequestsQuery.data?.data || []).length === 0}
            emptyTitle="Aucune requete Loi 09-08 / RGPD"
            emptyDescription="Les demandes d export et de droit a l oubli sont journalisees ici."
          >
            <EnterpriseDataTable
              caption="Registre des demandes Loi 09-08 et RGPD"
              rows={privacyRequestsQuery.data?.data || []}
              columns={[
                {
                  key: 'reference',
                  header: 'Reference',
                  render: (r: any) => (
                    <span className="font-mono text-xs font-semibold text-ink">{r.reference}</span>
                  ),
                },
                {
                  key: 'requestType',
                  header: 'Type / Reglementation',
                  render: (r: any) => (
                    <span className="text-xs text-ink">
                      {r.requestType} ({r.regulation})
                    </span>
                  ),
                },
                {
                  key: 'subjectEmail',
                  header: 'Sujet',
                  render: (r: any) => (
                    <span className="font-mono text-xs text-muted">{r.subjectEmail}</span>
                  ),
                },
                {
                  key: 'status',
                  header: 'Statut',
                  render: (r: any) => (
                    <StatusTag
                      tone={r.status === 'COMPLETED' ? 'ok' : 'warn'}
                      label={r.status}
                    />
                  ),
                },
                {
                  key: 'action',
                  header: 'Execution',
                  hideable: false,
                  render: (r: any) =>
                    r.requestType === 'ERASURE' && r.status === 'PENDING_REVIEW' ? (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmErasure({
                            id: r.id,
                            reference: r.reference,
                            email: r.subjectEmail || '',
                          })
                        }
                        className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                      >
                        Executer Pseudonymisation
                      </button>
                    ) : (
                      <span className="text-xs text-muted">Archive</span>
                    ),
                },
              ]}
            />
          </DataStateView>
        </div>
      )}

      {tab === 'audit' && (
        <DataStateView
          loading={auditQuery.isLoading}
          error={auditQuery.error as Error | null}
          empty={(auditQuery.data?.data || []).length === 0}
          emptyTitle="Aucune entree d audit"
          emptyDescription="Toutes les mutations API sont automatiquement tracees."
        >
          <EnterpriseDataTable
            caption="Journal d audit securite"
            rows={auditQuery.data?.data || []}
            columns={[
              {
                key: 'createdAt',
                header: 'Horodatage',
                sortable: true,
                render: (log: any) => (
                  <span className="font-mono text-xs text-muted">
                    {new Date(log.createdAt).toLocaleString('fr-MA')}
                  </span>
                ),
              },
              {
                key: 'actorEmail',
                header: 'Operateur',
                sortable: true,
                render: (log: any) => (
                  <span className="text-xs text-ink">
                    {log.actorEmail || 'Webhook / Systeme'}
                  </span>
                ),
              },
              {
                key: 'action',
                header: 'Action HTTP',
                sortable: true,
                render: (log: any) => (
                  <span className="font-mono text-xs font-semibold text-ink">
                    {log.action}
                  </span>
                ),
              },
              {
                key: 'entityType',
                header: 'Module',
                sortable: true,
                render: (log: any) => (
                  <StatusTag tone="neutral" label={log.entityType} />
                ),
              },
              {
                key: 'requestId',
                header: 'Request ID',
                render: (log: any) => (
                  <span className="font-mono text-xs text-muted">
                    {log.requestId?.slice(0, 12) || '-'}
                  </span>
                ),
              },
            ]}
          />
        </DataStateView>
      )}

      <ModalDialog
        open={Boolean(configAdapter)}
        onClose={() => setConfigAdapter(null)}
        title={`Configurer ${configAdapter?.displayName || ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            configureAdapterMutation.mutate();
          }}
          className="space-y-3"
        >
          <p className="text-xs text-muted">
            Les cles sont chiffrees avec AES-256-GCM cote serveur et ne sont jamais renvoyees en clair.
          </p>
          <div className="flex flex-col gap-1">
            <label htmlFor="adp-secret" className="text-xs font-medium text-ink">
              Cle API / Client Secret <span aria-hidden="true">*</span>
            </label>
            <input
              id="adp-secret"
              type="password"
              required
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="Coller la cle officielle du fournisseur"
              className="rounded-control border border-control bg-surface px-3 py-2 font-mono text-sm text-ink"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-control bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink"
          >
            Chiffrer et Enregistrer dans le Coffre
          </button>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(confirmErasure)}
        onClose={() => setConfirmErasure(null)}
        title="Executer l'anonymisation Loi 09-08 / RGPD ?"
        description={`Le dossier ${confirmErasure?.reference || ''} (${confirmErasure?.email || ''}) sera pseudonymise de maniere irreversible tout en conservant les pieces comptables legales.`}
        confirmLabel="Executer la pseudonymisation"
        destructive
        busy={executeErasureMutation.isPending}
        onConfirm={() => {
          if (!confirmErasure) return;
          executeErasureMutation.mutate(confirmErasure.id);
          setConfirmErasure(null);
        }}
      />
    </div>
  );
}
