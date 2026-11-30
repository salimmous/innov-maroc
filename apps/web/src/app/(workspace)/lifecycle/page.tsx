'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import {
  DataStateView,
  EnterpriseDataTable,
  KpiMetricCard,
  ModalDialog,
  PageHeader,
  StatusTag,
  formatMad,
} from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/overlays';

type LifecycleTab =
  | 'identities'
  | 'duplicates'
  | 'forms'
  | 'acquisition'
  | 'appointments'
  | 'followups'
  | 'training-sales';

const VALID_TABS: LifecycleTab[] = [
  'identities',
  'duplicates',
  'forms',
  'acquisition',
  'appointments',
  'followups',
  'training-sales',
];

export default function AutonomousLifecycleHubPage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const paramTab = searchParams.get('tab') as LifecycleTab | null;
  const [tab, setTab] = useState<LifecycleTab>(
    paramTab && VALID_TABS.includes(paramTab) ? paramTab : 'identities',
  );
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [confirmMerge, setConfirmMerge] = useState<{
    primaryId: string;
    secondaryId: string;
    reason?: string;
  } | null>(null);

  useEffect(() => {
    if (paramTab && VALID_TABS.includes(paramTab) && paramTab !== tab) {
      setTab(paramTab);
    }
  }, [paramTab, tab]);

  const switchTab = (next: LifecycleTab) => {
    setTab(next);
    router.replace(`/lifecycle?tab=${next}`, { scroll: false });
  };

  // Form A: Restez informe state
  const [newsletterForm, setNewsletterForm] = useState({
    societe: '',
    poste: '',
    email: '',
    selectedCodes: ['formation_1360', 'formation_1'] as string[],
    marketingConsent: true,
    captcha: 'IM2026',
  });

  // Form B: Prendre RDV state
  const [rdvForm, setRdvForm] = useState({
    societe: '',
    telephone: '',
    email: '',
    message: '',
    preferredDate: '',
    captcha: 'RDV2026',
  });

  // Confirm Appointment Modal state
  const [confirmingApt, setConfirmingApt] = useState<any | null>(null);
  const [confirmStartIso, setConfirmStartIso] = useState('');

  // Suppression Opt-Out Modal state
  const [optOutOpen, setOptOutOpen] = useState(false);
  const [optOutForm, setOptOutForm] = useState({
    email: '',
    scope: 'MARKETING_ONLY',
    reason: 'Demande explicite de desinscription marketing (Loi 09-08)',
  });

  // Training Sales Recommendation state
  const [recForm, setRecForm] = useState({
    customerId: '',
    query: 'Audit Achat et Negociation Fournisseurs',
    requestedFormat: 'IN_COMPANY',
    participantCount: 8,
    preferredCity: 'Casablanca',
    csfRequested: true,
    prepareDraftQuotation: true,
  });
  const [recResult, setRecResult] = useState<any | null>(null);

  // Queries
  const identitiesQuery = useQuery({
    queryKey: ['lifecycle-identities'],
    queryFn: () => apiFetch<any[]>('/lifecycle/identities'),
  });

  const duplicatesQuery = useQuery({
    queryKey: ['lifecycle-duplicates'],
    queryFn: () => apiFetch<any[]>('/lifecycle/duplicates?status=ALL'),
  });

  const formOptionsQuery = useQuery({
    queryKey: ['lifecycle-form-options'],
    queryFn: () => apiFetch<any[]>('/lifecycle/forms/options'),
  });

  const acquisitionQuery = useQuery({
    queryKey: ['lifecycle-acquisition'],
    queryFn: () => apiFetch<any[]>('/lifecycle/acquisition/events'),
  });

  const appointmentReqsQuery = useQuery({
    queryKey: ['lifecycle-apt-reqs'],
    queryFn: () => apiFetch<any[]>('/lifecycle/appointments/requests'),
  });

  const appointmentsQuery = useQuery({
    queryKey: ['lifecycle-apts'],
    queryFn: () => apiFetch<any[]>('/lifecycle/appointments'),
  });

  const followUpRulesQuery = useQuery({
    queryKey: ['lifecycle-fup-rules'],
    queryFn: () => apiFetch<any[]>('/lifecycle/follow-ups/rules'),
  });

  const followUpTasksQuery = useQuery({
    queryKey: ['lifecycle-fup-tasks'],
    queryFn: () => apiFetch<any[]>('/lifecycle/follow-ups/tasks'),
  });

  const customersQuery = useQuery({
    queryKey: ['crm-customers-list'],
    queryFn: () => apiFetch<any[]>('/crm/customers?pageSize=50'),
  });

  // Mutations
  const submitNewsletterMutation = useMutation({
    mutationFn: () =>
      apiFetch('/lifecycle/forms/restez-informe', {
        method: 'POST',
        body: JSON.stringify({
          societe: newsletterForm.societe,
          poste: newsletterForm.poste,
          email: newsletterForm.email,
          categories: newsletterForm.selectedCodes,
          marketingConsent: newsletterForm.marketingConsent,
          captcha: newsletterForm.captcha,
          sourceUrl: 'https://innov-maroc.com/#form-newsletter',
        }),
      }),
    onSuccess: (res: any) => {
      setStatusFeedback(
        `Formulaire Restez informe capture : ${res.data.storedInterests?.length ?? 0} interet(s) conserves, separe des leads commerciaux.`,
      );
      setNewsletterForm({
        ...newsletterForm,
        societe: '',
        poste: '',
        email: '',
      });
      queryClient.invalidateQueries({ queryKey: ['lifecycle-identities'] });
      queryClient.invalidateQueries({ queryKey: ['lifecycle-acquisition'] });
    },
  });

  const submitRdvMutation = useMutation({
    mutationFn: () =>
      apiFetch('/lifecycle/forms/prendre-rdv', {
        method: 'POST',
        body: JSON.stringify({
          societe: rdvForm.societe,
          telephone: rdvForm.telephone,
          email: rdvForm.email,
          message: rdvForm.message,
          preferredDate: rdvForm.preferredDate || undefined,
          captcha: rdvForm.captcha,
          sourceUrl: 'https://innov-maroc.com/#form-rdv',
        }),
      }),
    onSuccess: (res: any) => {
      setStatusFeedback(
        `Demande RDV ${res.data.appointmentRequest?.reference} enregistree (Statut: PENDING_REVIEW - en attente de confirmation de creneau).`,
      );
      setRdvForm({
        ...rdvForm,
        societe: '',
        telephone: '',
        email: '',
        message: '',
      });
      queryClient.invalidateQueries({ queryKey: ['lifecycle-apt-reqs'] });
      queryClient.invalidateQueries({ queryKey: ['lifecycle-acquisition'] });
      queryClient.invalidateQueries({ queryKey: ['lifecycle-identities'] });
    },
  });

  const mergeIdentitiesMutation = useMutation({
    mutationFn: ({ primaryId, secondaryId }: { primaryId: string; secondaryId: string }) =>
      apiFetch(`/lifecycle/identities/${primaryId}/merge`, {
        method: 'POST',
        body: JSON.stringify({ secondaryIdentityId: secondaryId }),
      }),
    onSuccess: () => {
      setStatusFeedback('Identites fusionnees manuellement avec transfert integral de l historique.');
      queryClient.invalidateQueries({ queryKey: ['lifecycle-duplicates'] });
      queryClient.invalidateQueries({ queryKey: ['lifecycle-identities'] });
    },
  });

  const dismissDuplicateMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/lifecycle/duplicates/${id}/dismiss`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['lifecycle-duplicates'] }),
  });

  const replayAcqMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/lifecycle/acquisition/events/${id}/replay`, { method: 'POST' }),
    onSuccess: () => {
      setStatusFeedback('Evenement d acquisition rejoue avec succes sans doublon.');
      queryClient.invalidateQueries({ queryKey: ['lifecycle-acquisition'] });
    },
  });

  const proposeSlotsMutation = useMutation({
    mutationFn: (reqId: string) =>
      apiFetch(`/lifecycle/appointments/requests/${reqId}/propose`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: (res: any) => {
      setStatusFeedback(
        `Proposition de creneaux generee (${res.data.appointment?.reference}) - statut PROPOSED.`,
      );
      queryClient.invalidateQueries({ queryKey: ['lifecycle-apt-reqs'] });
      queryClient.invalidateQueries({ queryKey: ['lifecycle-apts'] });
    },
  });

  const confirmAptMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/lifecycle/appointments/${confirmingApt.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ scheduledStartAt: confirmStartIso }),
      }),
    onSuccess: () => {
      setConfirmingApt(null);
      setConfirmStartIso('');
      setStatusFeedback('Rendez-vous confirme avec rappel automatique planifie.');
      queryClient.invalidateQueries({ queryKey: ['lifecycle-apts'] });
      queryClient.invalidateQueries({ queryKey: ['lifecycle-apt-reqs'] });
    },
  });

  const evaluateFollowUpsMutation = useMutation({
    mutationFn: () =>
      apiFetch('/lifecycle/follow-ups/evaluate', {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: (res: any) => {
      setStatusFeedback(
        `Evaluation persistante terminee : ${res.data.promoted} relance(s) declenchee(s), ${res.data.escalated} escaladee(s).`,
      );
      queryClient.invalidateQueries({ queryKey: ['lifecycle-fup-tasks'] });
    },
  });

  const stopSequenceMutation = useMutation({
    mutationFn: (identityId: string) =>
      apiFetch('/lifecycle/follow-ups/stop', {
        method: 'POST',
        body: JSON.stringify({ identityId, stopReason: 'HUMAN_TAKEOVER' }),
      }),
    onSuccess: (res: any) => {
      setStatusFeedback(
        `Arret immediat : ${res.data.stoppedCount} relance(s) programmee(s) stoppee(s) (HUMAN_TAKEOVER).`,
      );
      queryClient.invalidateQueries({ queryKey: ['lifecycle-fup-tasks'] });
    },
  });

  const optOutMutation = useMutation({
    mutationFn: () =>
      apiFetch('/lifecycle/suppression/staff-opt-out', {
        method: 'POST',
        body: JSON.stringify({
          email: optOutForm.email,
          scope: optOutForm.scope,
          reason:
            (optOutForm as { reason?: string }).reason?.trim() ||
            'Suppression Loi 09-08 appliquee par equipe CRM',
        }),
      }),
    onSuccess: () => {
      setOptOutOpen(false);
      setStatusFeedback(
        'Suppression enregistree (campagnes futures exclues ; communications transactionnelles gouvernees separement).',
      );
      queryClient.invalidateQueries({ queryKey: ['lifecycle-identities'] });
    },
    onError: (err: Error) => {
      setStatusFeedback(`Erreur suppression : ${err.message}`);
    },
  });

  const recommendTrainingMutation = useMutation({
    mutationFn: () =>
      apiFetch('/lifecycle/training-sales/recommend', {
        method: 'POST',
        body: JSON.stringify({
          ...recForm,
          customerId: recForm.customerId || undefined,
          participantCount: Number(recForm.participantCount),
        }),
      }),
    onSuccess: (res: any) => {
      setRecResult(res.data);
      queryClient.invalidateQueries({ queryKey: ['lifecycle-fup-tasks'] });
    },
  });

  const identities = identitiesQuery.data?.data || [];
  const duplicates = duplicatesQuery.data?.data || [];
  const formOptions = formOptionsQuery.data?.data || [];
  const acquisitionEvents = acquisitionQuery.data?.data || [];
  const aptRequests = appointmentReqsQuery.data?.data || [];
  const appointments = appointmentsQuery.data?.data || [];
  const followUpRules = followUpRulesQuery.data?.data || [];
  const followUpTasks = followUpTasksQuery.data?.data || [];
  const customers = customersQuery.data?.data || [];

  const pendingDupesCount = duplicates.filter((d: any) => d.status === 'PENDING_REVIEW').length;
  const manualReviewAcqCount = acquisitionEvents.filter(
    (e: any) => e.processingStatus === 'NEEDS_MANUAL_REVIEW',
  ).length;
  const pendingAptReqsCount = aptRequests.filter(
    (r: any) => r.status !== 'CONFIRMED' && r.status !== 'CANCELLED',
  ).length;
  const activeFupCount = followUpTasks.filter(
    (t: any) => t.status === 'SCHEDULED' || t.status === 'SUGGESTED',
  ).length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Customer Lifecycle & Acquisition"
        description="Identite client unifiee, detection de doublons, formulaires innov-maroc.com, rendez-vous et sequences de relance automatisees."
        actions={
          <>
            <button
              type="button"
              onClick={() => setOptOutOpen(true)}
              className="rounded-control border border-control bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-elevated"
            >
              + Suppression / Opt-Out Loi 09-08
            </button>
            <button
              type="button"
              onClick={() => switchTab('forms')}
              className="rounded-control bg-brand px-3 py-1.5 text-xs font-semibold text-brand-ink"
            >
              Formulaires Site Web
            </button>
          </>
        }
      />

      {statusFeedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-panel border border-edge bg-surface px-4 py-2.5 text-xs"
        >
          <div className="flex items-center gap-2">
            <StatusTag tone="ok" label="Cycle de vie" />
            <span className="font-medium text-ink">{statusFeedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusFeedback(null)}
            className="text-muted underline hover:text-ink min-h-0 py-0.5"
          >
            Fermer
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiMetricCard
          label="Identites Unifiees"
          value={identities.length}
          subtext="B2B, individuels & abonnes"
          onAction={() => switchTab('identities')}
        />
        <KpiMetricCard
          label="Doublons Ambigus"
          value={pendingDupesCount}
          subtext="Fusion manuelle uniquement"
          tone={pendingDupesCount > 0 ? 'warn' : 'ok'}
          onAction={() => switchTab('duplicates')}
        />
        <KpiMetricCard
          label="Flux Acquisition"
          value={acquisitionEvents.length}
          subtext={`${manualReviewAcqCount} en revue manuelle`}
          tone={manualReviewAcqCount > 0 ? 'err' : 'ok'}
          onAction={() => switchTab('acquisition')}
        />
        <KpiMetricCard
          label="Demandes RDV"
          value={pendingAptReqsCount}
          subtext={`${appointments.length} RDV planifies`}
          tone={pendingAptReqsCount > 0 ? 'warn' : 'ok'}
          onAction={() => switchTab('appointments')}
        />
        <KpiMetricCard
          label="Relances Actives"
          value={activeFupCount}
          subtext={`${followUpRules.length} sequences J0-J+15`}
          onAction={() => switchTab('followups')}
        />
      </div>

      <div className="enterprise-tablist" role="tablist" aria-label="Modules Cycle de Vie Client">
        {(
          [
            ['identities', `Identites Unifiees (${identities.length})`],
            ['duplicates', `Doublons a Valider (${pendingDupesCount})`],
            ['forms', 'Formulaires innov-maroc.com'],
            ['acquisition', `Acquisition Universelle (${acquisitionEvents.length})`],
            ['appointments', `Rendez-vous & Calendrier (${aptRequests.length})`],
            ['followups', `Moteur de Relances (${followUpTasks.length})`],
            ['training-sales', 'Automation Vente Formation'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            id={`lc-tab-${id}`}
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

      {tab === 'identities' && (
        <div role="tabpanel" aria-labelledby="lc-tab-identities">
          <DataStateView
            loading={identitiesQuery.isLoading}
            error={identitiesQuery.error as Error | null}
            empty={identities.length === 0}
            emptyTitle="Aucune identite unifiee enregistree"
            emptyDescription="Les identites sont creees et rapprochees automatiquement sur chaque formulaire, email, WhatsApp ou saisie CRM."
          >
            <EnterpriseDataTable
              caption="Registre central des identites clients"
              rows={identities}
              columns={[
                {
                  key: 'reference',
                  header: 'Ref. Identite',
                  sortable: true,
                  render: (idn: any) => (
                    <span className="font-mono text-xs font-semibold text-ink">
                      {idn.reference}
                    </span>
                  ),
                },
                {
                  key: 'displayName',
                  header: 'Identite / Entreprise',
                  sortable: true,
                  render: (idn: any) => (
                    <div className="text-xs">
                      <div className="font-semibold text-ink">{idn.displayName}</div>
                      <div className="text-muted">
                        Emails: {(idn.emailsJson || []).join(', ') || '-'} | Tel:{' '}
                        {(idn.phonesJson || []).join(', ') || '-'}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'lifecycleStage',
                  header: 'Etape & Type',
                  sortable: true,
                  render: (idn: any) => (
                    <div className="flex flex-wrap gap-1">
                      <StatusTag
                        tone={idn.isMarketingOnly ? 'neutral' : 'brand'}
                        label={idn.isMarketingOnly ? 'ABONNE NEWSLETTER' : idn.lifecycleStage}
                      />
                      {idn.doNotContact && <StatusTag tone="err" label="DO NOT CONTACT" />}
                    </div>
                  ),
                },
                {
                  key: 'interests',
                  header: 'Centres d interet',
                  render: (idn: any) => (
                    <span className="text-xs text-muted">
                      {(idn.interests || []).map((i: any) => i.label).slice(0, 2).join(', ') || '-'}
                    </span>
                  ),
                },
                {
                  key: 'nextActionText',
                  header: 'Prochaine Action',
                  render: (idn: any) => (
                    <div className="text-xs">
                      <div className="text-ink">{idn.nextActionText || 'A planifier'}</div>
                      {idn.nextActionAt && (
                        <div className="font-mono text-[11px] text-muted">
                          {new Date(idn.nextActionAt).toLocaleDateString('fr-MA')}
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  hideable: false,
                  render: (idn: any) => (
                    <div className="flex flex-wrap gap-1.5">
                      {idn.customer?.id && (
                        <Link
                          href={`/crm/customers/${idn.customer.id}`}
                          className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                        >
                          Vue 360
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => stopSequenceMutation.mutate(idn.id)}
                        className="rounded-control border border-control bg-surface px-2 py-1 text-xs text-ink hover:bg-elevated"
                      >
                        Reprise Humaine
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          </DataStateView>
        </div>
      )}

      {tab === 'duplicates' && (
        <div role="tabpanel" aria-labelledby="lc-tab-duplicates">
          <DataStateView
            loading={duplicatesQuery.isLoading}
            error={duplicatesQuery.error as Error | null}
            empty={duplicates.length === 0}
            emptyTitle="Aucun doublon ambigu detecte"
            emptyDescription="Les identites ambigues (meme entreprise mais email/telephone differents) apparaissent ici sans fusion automatique."
          >
            <EnterpriseDataTable
              caption="Suggestions de doublons pour validation manuelle"
              rows={duplicates}
              columns={[
                {
                  key: 'source',
                  header: 'Identite Entrante',
                  render: (d: any) => (
                    <div className="text-xs">
                      <div className="font-semibold text-ink">
                        {d.sourceIdentity?.displayName} ({d.sourceIdentity?.reference})
                      </div>
                      <div className="font-mono text-muted">
                        {d.sourceIdentity?.primaryEmail || d.sourceIdentity?.primaryPhone}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'target',
                  header: 'Identite Existante Cible',
                  render: (d: any) => (
                    <div className="text-xs">
                      <div className="font-semibold text-ink">
                        {d.targetIdentity?.displayName} ({d.targetIdentity?.reference})
                      </div>
                      <div className="font-mono text-muted">
                        {d.targetIdentity?.primaryEmail || d.targetIdentity?.primaryPhone}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'confidenceScore',
                  header: 'Motif & Score',
                  render: (d: any) => (
                    <div className="text-xs">
                      <StatusTag tone="warn" label={`${d.confidenceScore}%`} />
                      <div className="text-muted mt-0.5">
                        {(d.matchReasonsJson || []).join('; ')}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'status',
                  header: 'Statut',
                  render: (d: any) => (
                    <StatusTag
                      tone={d.status === 'PENDING_REVIEW' ? 'warn' : 'ok'}
                      label={d.status}
                    />
                  ),
                },
                {
                  key: 'action',
                  header: 'Decision Humaine',
                  hideable: false,
                  render: (d: any) =>
                    d.status === 'PENDING_REVIEW' && d.targetIdentityId && d.sourceIdentityId ? (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmMerge({
                              primaryId: d.targetIdentityId,
                              secondaryId: d.sourceIdentityId,
                              reason: d.matchReason,
                            })
                          }
                          className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                        >
                          Fusionner
                        </button>
                        <button
                          type="button"
                          onClick={() => dismissDuplicateMutation.mutate(d.id)}
                          className="rounded-control border border-control bg-surface px-2.5 py-1 text-xs text-ink"
                        >
                          Ecarter
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted">Traite</span>
                    ),
                },
              ]}
            />
          </DataStateView>
        </div>
      )}

      {tab === 'forms' && (
        <div
          role="tabpanel"
          aria-labelledby="lc-tab-forms"
          className="grid grid-cols-1 lg:grid-cols-2 gap-4"
        >
          {/* FORM A: RESTEZ INFORME */}
          <section className="rounded-panel border border-edge bg-surface p-5 space-y-3">
            <div className="border-b border-edge pb-2">
              <h2 id="form-a-heading" className="text-sm font-semibold text-ink">
                FORM A : Restez informe (#form-newsletter innov-maroc.com)
              </h2>
              <p className="text-xs text-muted">
                Conserve toutes les categories cochees (82 options reelles Formations & Conseil) et separe strictement l abonnement newsletter des leads commerciaux.
              </p>
            </div>
            <form
              aria-labelledby="form-a-heading"
              onSubmit={(e) => {
                e.preventDefault();
                submitNewsletterMutation.mutate();
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="nl-soc" className="text-xs font-medium text-ink">
                    Societe <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="nl-soc"
                    name="societe"
                    required
                    value={newsletterForm.societe}
                    onChange={(e) =>
                      setNewsletterForm({ ...newsletterForm, societe: e.target.value })
                    }
                    className="rounded-control border border-control bg-canvas px-3 py-2 text-xs text-ink"
                  />
                  <span className="field-error-msg">Renseignez le nom de la societe.</span>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="nl-pos" className="text-xs font-medium text-ink">
                    Poste <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="nl-pos"
                    name="poste"
                    required
                    value={newsletterForm.poste}
                    onChange={(e) =>
                      setNewsletterForm({ ...newsletterForm, poste: e.target.value })
                    }
                    className="rounded-control border border-control bg-canvas px-3 py-2 text-xs text-ink"
                  />
                  <span className="field-error-msg">Renseignez votre fonction.</span>
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="nl-mail" className="text-xs font-medium text-ink">
                  Email professionnel <span aria-hidden="true">*</span>
                </label>
                <input
                  id="nl-mail"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={newsletterForm.email}
                  onChange={(e) =>
                    setNewsletterForm({ ...newsletterForm, email: e.target.value })
                  }
                  className="rounded-control border border-control bg-canvas px-3 py-2 text-xs text-ink"
                />
                <span className="field-error-msg">
                  Saisissez une adresse email valide (ex: direction@entreprise.ma).
                </span>
              </div>

              <fieldset className="rounded-control border border-edge bg-canvas p-3">
                <legend className="px-1 text-xs font-semibold text-ink">
                  Selectionnez selon votre souhait ({newsletterForm.selectedCodes.length} cochee(s))
                </legend>
                <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-1">
                  {formOptions.map((opt: any) => {
                    const checked = newsletterForm.selectedCodes.includes(opt.code);
                    return (
                      <div key={opt.code} className="flex items-center gap-2 text-xs">
                        <input
                          id={`opt-${opt.code}`}
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...newsletterForm.selectedCodes, opt.code]
                              : newsletterForm.selectedCodes.filter((c) => c !== opt.code);
                            setNewsletterForm({ ...newsletterForm, selectedCodes: next });
                          }}
                        />
                        <label htmlFor={`opt-${opt.code}`} className="text-ink cursor-pointer">
                          {opt.label}
                        </label>
                      </div>
                    );
                  })}
                </div>
              </fieldset>

              <div className="flex items-center gap-2 text-xs">
                <input
                  id="nl-consent"
                  type="checkbox"
                  checked={newsletterForm.marketingConsent}
                  onChange={(e) =>
                    setNewsletterForm({
                      ...newsletterForm,
                      marketingConsent: e.target.checked,
                    })
                  }
                />
                <label htmlFor="nl-consent" className="text-ink">
                  J accepte de recevoir les actualites formation INNOV MAROC (Consentement Loi 09-08)
                </label>
              </div>

              <button
                type="submit"
                disabled={submitNewsletterMutation.isPending}
                className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
              >
                {submitNewsletterMutation.isPending
                  ? 'Verification CAPTCHA & Enregistrement...'
                  : 'Soumettre Formulaire Restez Informe'}
              </button>
            </form>
          </section>

          {/* FORM B: PRENDRE RENDEZ-VOUS */}
          <section className="rounded-panel border border-edge bg-surface p-5 space-y-3">
            <div className="border-b border-edge pb-2">
              <h2 id="form-b-heading" className="text-sm font-semibold text-ink">
                FORM B : Prendre Rendez-vous (#form-rdv innov-maroc.com)
              </h2>
              <p className="text-xs text-muted">
                Analyse le besoin par IA (Formation vs Conseil), identifie le client, assigne un conseiller et cree une demande de RDV sans jamais confirmer automatiquement sans accord.
              </p>
            </div>
            <form
              aria-labelledby="form-b-heading"
              onSubmit={(e) => {
                e.preventDefault();
                submitRdvMutation.mutate();
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="rdv-soc" className="text-xs font-medium text-ink">
                    Societe <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="rdv-soc"
                    name="societe"
                    required
                    value={rdvForm.societe}
                    onChange={(e) => setRdvForm({ ...rdvForm, societe: e.target.value })}
                    className="rounded-control border border-control bg-canvas px-3 py-2 text-xs text-ink"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="rdv-tel" className="text-xs font-medium text-ink">
                    Telephone <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="rdv-tel"
                    name="telephone"
                    type="tel"
                    required
                    autoComplete="tel"
                    value={rdvForm.telephone}
                    onChange={(e) => setRdvForm({ ...rdvForm, telephone: e.target.value })}
                    placeholder="+212 6..."
                    className="rounded-control border border-control bg-canvas px-3 py-2 text-xs text-ink"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="rdv-mail" className="text-xs font-medium text-ink">
                    Email <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="rdv-mail"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    autoCorrect="off"
                    value={rdvForm.email}
                    onChange={(e) => setRdvForm({ ...rdvForm, email: e.target.value })}
                    className="rounded-control border border-control bg-canvas px-3 py-2 text-xs text-ink"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="rdv-date" className="text-xs font-medium text-ink">
                    Date souhaitee (optionnel)
                  </label>
                  <input
                    id="rdv-date"
                    name="preferredDate"
                    type="date"
                    value={rdvForm.preferredDate}
                    onChange={(e) => setRdvForm({ ...rdvForm, preferredDate: e.target.value })}
                    className="rounded-control border border-control bg-canvas px-3 py-2 text-xs text-ink"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="rdv-msg" className="text-xs font-medium text-ink">
                  Message / Besoin <span aria-hidden="true">*</span>
                </label>
                <textarea
                  id="rdv-msg"
                  name="message"
                  rows={3}
                  required
                  value={rdvForm.message}
                  onChange={(e) => setRdvForm({ ...rdvForm, message: e.target.value })}
                  placeholder="Ex: Demande de cadrage Intra-entreprise Achats ou Conseil AMOA SI..."
                  className="rounded-control border border-control bg-canvas p-2.5 text-xs text-ink"
                />
              </div>

              <button
                type="submit"
                disabled={submitRdvMutation.isPending}
                className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
              >
                {submitRdvMutation.isPending
                  ? 'Analyse IA & Planification...'
                  : 'Demander un Rendez-vous'}
              </button>
            </form>
          </section>
        </div>
      )}

      {tab === 'acquisition' && (
        <div role="tabpanel" aria-labelledby="lc-tab-acquisition">
          <DataStateView
            loading={acquisitionQuery.isLoading}
            error={acquisitionQuery.error as Error | null}
            empty={acquisitionEvents.length === 0}
            emptyTitle="Aucun evenement d acquisition"
            emptyDescription="Tous les flux entrants (Formulaires web, Outlook, WhatsApp, Meta Lead Ads, LinkedIn, CSV, API) sont traces ici."
          >
            <EnterpriseDataTable
              caption="Journal universel d acquisition des leads"
              rows={acquisitionEvents}
              columns={[
                {
                  key: 'reference',
                  header: 'Ref. / Date',
                  sortable: true,
                  render: (ev: any) => (
                    <div className="text-xs">
                      <div className="font-mono font-semibold text-ink">{ev.reference}</div>
                      <div className="font-mono text-[11px] text-muted">
                        {new Date(ev.submittedAt).toLocaleString('fr-MA')}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'channel',
                  header: 'Canal & Source',
                  sortable: true,
                  render: (ev: any) => (
                    <div className="text-xs">
                      <div className="font-semibold text-ink">{ev.sourceCode}</div>
                      <div className="text-muted">
                        {ev.channel} {ev.formType ? `(${ev.formType})` : ''}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'identity',
                  header: 'Identite Rattachee',
                  render: (ev: any) => (
                    <span className="text-xs text-ink">
                      {ev.identity?.displayName || 'En cours'} ({ev.identity?.reference || '-'})
                    </span>
                  ),
                },
                {
                  key: 'processingStatus',
                  header: 'Statut Traitement',
                  sortable: true,
                  render: (ev: any) => (
                    <StatusTag
                      tone={
                        ev.processingStatus === 'PROCESSED'
                          ? 'ok'
                          : ev.processingStatus === 'NEEDS_MANUAL_REVIEW'
                            ? 'warn'
                            : 'err'
                      }
                      label={ev.processingStatus}
                    />
                  ),
                },
                {
                  key: 'replay',
                  header: 'Reprise / Rejeu',
                  hideable: false,
                  render: (ev: any) =>
                    ev.processingStatus === 'NEEDS_MANUAL_REVIEW' ||
                    ev.processingStatus === 'FAILED' ? (
                      <button
                        type="button"
                        onClick={() => replayAcqMutation.mutate(ev.id)}
                        className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                      >
                        Rejouer sans doublon
                      </button>
                    ) : (
                      <span className="text-xs text-muted">Complet</span>
                    ),
                },
              ]}
            />
          </DataStateView>
        </div>
      )}

      {tab === 'appointments' && (
        <div role="tabpanel" aria-labelledby="lc-tab-appointments" className="space-y-4">
          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-ink">
              Demandes de Rendez-vous ({aptRequests.length})
            </h2>
            <EnterpriseDataTable
              caption="Demandes de rendez-vous entrantes"
              rows={aptRequests}
              columns={[
                {
                  key: 'reference',
                  header: 'Ref.',
                  sortable: true,
                  render: (r: any) => (
                    <span className="font-mono text-xs font-semibold text-ink">
                      {r.reference}
                    </span>
                  ),
                },
                {
                  key: 'companyName',
                  header: 'Entreprise & Besoin',
                  render: (r: any) => (
                    <div className="text-xs">
                      <div className="font-semibold text-ink">
                        {r.companyName} ({r.requestedType})
                      </div>
                      <div className="text-muted">{r.customerMessage}</div>
                    </div>
                  ),
                },
                {
                  key: 'status',
                  header: 'Statut',
                  render: (r: any) => (
                    <StatusTag
                      tone={r.status === 'CONFIRMED' ? 'ok' : 'warn'}
                      label={r.status}
                    />
                  ),
                },
                {
                  key: 'action',
                  header: 'Planification',
                  hideable: false,
                  render: (r: any) =>
                    r.status === 'REQUESTED' || r.status === 'PENDING_REVIEW' ? (
                      <button
                        type="button"
                        onClick={() => proposeSlotsMutation.mutate(r.id)}
                        className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                      >
                        Proposer Creneaux
                      </button>
                    ) : (
                      <span className="text-xs text-muted">{r.status}</span>
                    ),
                },
              ]}
            />
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-ink">
              Rendez-vous Planifies & Confirmes ({appointments.length})
            </h2>
            <EnterpriseDataTable
              caption="Calendrier des rendez-vous commerciaux et pedagogiques"
              rows={appointments}
              columns={[
                {
                  key: 'reference',
                  header: 'Ref.',
                  render: (a: any) => (
                    <span className="font-mono text-xs font-semibold text-ink">
                      {a.reference}
                    </span>
                  ),
                },
                {
                  key: 'title',
                  header: 'Objet & Conseiller',
                  render: (a: any) => (
                    <div className="text-xs">
                      <div className="font-semibold text-ink">{a.title}</div>
                      <div className="text-muted">
                        Organisateur:{' '}
                        {a.organizer
                          ? `${a.organizer.firstName} ${a.organizer.lastName}`
                          : '-'}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'scheduledStartAt',
                  header: 'Creneau Convenu',
                  render: (a: any) => (
                    <span className="font-mono text-xs text-ink">
                      {a.scheduledStartAt
                        ? new Date(a.scheduledStartAt).toLocaleString('fr-MA')
                        : 'En attente accord client'}
                    </span>
                  ),
                },
                {
                  key: 'status',
                  header: 'Statut',
                  render: (a: any) => (
                    <StatusTag
                      tone={a.status === 'CONFIRMED' || a.status === 'COMPLETED' ? 'ok' : 'warn'}
                      label={a.status}
                    />
                  ),
                },
                {
                  key: 'confirm',
                  header: 'Action',
                  hideable: false,
                  render: (a: any) =>
                    a.status === 'PROPOSED' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmingApt(a);
                          const firstSlot = Array.isArray(a.proposedSlotsJson)
                            ? a.proposedSlotsJson[0]?.startIso
                            : '';
                          setConfirmStartIso(
                            firstSlot ? firstSlot.slice(0, 16) : '',
                          );
                        }}
                        className="rounded-control bg-brand px-2.5 py-1 text-xs font-semibold text-brand-ink"
                      >
                        Confirmer Date & Heure
                      </button>
                    ) : (
                      <span className="text-xs text-muted">-</span>
                    ),
                },
              ]}
            />
          </section>
        </div>
      )}

      {tab === 'followups' && (
        <div role="tabpanel" aria-labelledby="lc-tab-followups" className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                File Persistante des Relances (Arret immediat sur reponse client ou desinscription)
              </h2>
              <p className="text-xs text-muted">
                Sequences configurables J0 / J+2 / J+5 / J+10 (alerte manager) / J+15 (nurturing) pilotees cote serveur PostgreSQL.
              </p>
            </div>
            <button
              type="button"
              onClick={() => evaluateFollowUpsMutation.mutate()}
              className="rounded-control bg-brand px-3 py-1.5 text-xs font-semibold text-brand-ink"
            >
              Evaluer les Echeances Maintenant
            </button>
          </div>

          <EnterpriseDataTable
            caption="Taches du moteur de relance persistant"
            rows={followUpTasks}
            columns={[
              {
                key: 'reference',
                header: 'Ref. / Etape',
                render: (t: any) => (
                  <div className="text-xs">
                    <div className="font-mono font-semibold text-ink">{t.reference}</div>
                    <div className="text-muted">J+{t.dayOffset} (Escalade N{t.escalationLevel})</div>
                  </div>
                ),
              },
              {
                key: 'title',
                header: 'Action & Suggestion IA',
                render: (t: any) => (
                  <div className="text-xs">
                    <div className="font-semibold text-ink">{t.title}</div>
                    <div className="text-muted line-clamp-2">{t.aiSuggestedMessage}</div>
                  </div>
                ),
              },
              {
                key: 'scheduledFor',
                header: 'Echeance UTC',
                sortable: true,
                render: (t: any) => (
                  <span className="font-mono text-xs text-muted">
                    {new Date(t.scheduledFor).toLocaleDateString('fr-MA')}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Statut / Motif Arret',
                render: (t: any) => (
                  <div className="text-xs">
                    <StatusTag
                      tone={
                        t.status === 'EXECUTED'
                          ? 'ok'
                          : t.status === 'STOPPED'
                            ? 'neutral'
                            : 'warn'
                      }
                      label={t.status}
                    />
                    {t.stopReason && (
                      <div className="font-mono text-[10px] text-muted mt-0.5">
                        {t.stopReason}
                      </div>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}

      {tab === 'training-sales' && (
        <div
          role="tabpanel"
          aria-labelledby="lc-tab-training-sales"
          className="grid grid-cols-1 lg:grid-cols-12 gap-4"
        >
          <section className="lg:col-span-5 rounded-panel border border-edge bg-surface p-5 space-y-3">
            <h2 className="text-sm font-semibold text-ink">
              Recommandation Verifiee & Preparation Devis
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                recommendTrainingMutation.mutate();
              }}
              className="space-y-3"
            >
              <div className="flex flex-col gap-1">
                <label htmlFor="ts-cust" className="text-xs font-medium text-ink">
                  Compte Client (pour creer Opportunite & Brouillon Devis)
                </label>
                <select
                  id="ts-cust"
                  value={recForm.customerId}
                  onChange={(e) => setRecForm({ ...recForm, customerId: e.target.value })}
                  className="rounded-control border border-control bg-canvas px-3 py-2 text-xs text-ink"
                >
                  <option value="">-- Recherche seule sans devis --</option>
                  {customers.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.displayName} ({c.customerCode})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="ts-q" className="text-xs font-medium text-ink">
                  Besoin client exprime <span aria-hidden="true">*</span>
                </label>
                <input
                  id="ts-q"
                  required
                  value={recForm.query}
                  onChange={(e) => setRecForm({ ...recForm, query: e.target.value })}
                  className="rounded-control border border-control bg-canvas px-3 py-2 text-xs text-ink"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="ts-fmt" className="text-xs font-medium text-ink">
                    Format
                  </label>
                  <select
                    id="ts-fmt"
                    value={recForm.requestedFormat}
                    onChange={(e) =>
                      setRecForm({ ...recForm, requestedFormat: e.target.value })
                    }
                    className="rounded-control border border-control bg-canvas px-3 py-2 text-xs text-ink"
                  >
                    <option value="IN_COMPANY">Intra-entreprise</option>
                    <option value="INTER_COMPANY">Inter-entreprises</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="ts-cnt" className="text-xs font-medium text-ink">
                    Participants
                  </label>
                  <input
                    id="ts-cnt"
                    type="number"
                    min={1}
                    value={recForm.participantCount}
                    onChange={(e) =>
                      setRecForm({ ...recForm, participantCount: Number(e.target.value) })
                    }
                    className="rounded-control border border-control bg-canvas px-3 py-2 text-xs text-ink"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={recommendTrainingMutation.isPending}
                className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
              >
                Verifier Catalogue, Sessions & Generer Recommandation
              </button>
            </form>
          </section>

          <section className="lg:col-span-7 rounded-panel border border-edge bg-surface p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-ink">
              Resultat Verifie (Zero Prix, Date ou Formateur Invente)
            </h2>
            {!recResult ? (
              <p className="text-muted">
                Saisissez un besoin formation pour interroger les 1 150 programmes verifies, les sessions planifiees et les tarifs publies.
              </p>
            ) : (
              <div className="space-y-3">
                <p className="rounded-control border border-edge bg-canvas p-3 text-ink font-medium">
                  {recResult.recommendationText}
                </p>
                <div className="space-y-1">
                  <div className="font-semibold text-ink">Programmes verifies correspondants :</div>
                  <ul className="divide-y divide-edge m-0 p-0 list-none">
                    {(recResult.recommendedProgrammes || []).map((p: any) => (
                      <li key={p.id} className="py-1.5 flex items-center justify-between gap-2">
                        <span>
                          <strong className="font-mono">{p.reference}</strong> - {p.title} ({p.durationDays}j)
                        </span>
                        <span className="font-mono text-muted">
                          {p.priceInterMad ? formatMad(p.priceInterMad) : 'Sur devis'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                {recResult.opportunity && (
                  <div className="rounded-control border border-edge bg-canvas p-3 flex items-center justify-between">
                    <span>
                      Opportunite <strong>{recResult.opportunity.reference}</strong> ouverte + Sequence J0-J+15 planifiee.
                    </span>
                    <StatusTag tone="ok" label={recResult.opportunity.lifecycleStageCode} />
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Confirm Appointment Modal */}
      <ModalDialog
        open={Boolean(confirmingApt)}
        onClose={() => setConfirmingApt(null)}
        title={`Confirmer la Date & Heure : ${confirmingApt?.reference || ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            confirmAptMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="apt-dt" className="text-xs font-medium text-ink">
              Date et heure convenues avec le client <span aria-hidden="true">*</span>
            </label>
            <input
              id="apt-dt"
              type="datetime-local"
              required
              value={confirmStartIso}
              onChange={(e) => setConfirmStartIso(e.target.value)}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <button
            type="submit"
            disabled={confirmAptMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
          >
            Valider la Confirmation Ferme du Rendez-vous
          </button>
        </form>
      </ModalDialog>

      {/* Marketing / Commercial Suppression Modal */}
      <ModalDialog
        open={optOutOpen}
        onClose={() => setOptOutOpen(false)}
        title="Enregistrer une Suppression / Desinscription (Loi 09-08)"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            optOutMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="sup-email" className="text-xs font-medium text-ink">
              Email du contact <span aria-hidden="true">*</span>
            </label>
            <input
              id="sup-email"
              type="email"
              required
              value={optOutForm.email}
              onChange={(e) => setOptOutForm({ ...optOutForm, email: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="sup-scope" className="text-xs font-medium text-ink">
              Portee de la suppression
            </label>
            <select
              id="sup-scope"
              value={optOutForm.scope}
              onChange={(e) => setOptOutForm({ ...optOutForm, scope: e.target.value })}
              className="rounded-control border border-control bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="MARKETING_ONLY">
                Marketing uniquement (maintenir les echanges transactionnels / facturation)
              </option>
              <option value="COMMERCIAL_AND_MARKETING">
                Prospection commerciale & Marketing (Do-Not-Contact complet hors pieces legales)
              </option>
            </select>
          </div>
          <button
            type="submit"
            disabled={optOutMutation.isPending}
            className="w-full rounded-control bg-brand px-4 py-2 text-xs font-semibold text-brand-ink"
          >
            Appliquer la Suppression Immediate
          </button>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(confirmMerge)}
        onClose={() => setConfirmMerge(null)}
        title="Fusionner ces deux identites Customer 360 ?"
        description={`Cette fusion consolide de maniere irreversible l'historique et les points d'identite (${confirmMerge?.reason || 'doublon detecte'}).`}
        confirmLabel="Confirmer la fusion"
        destructive
        busy={mergeIdentitiesMutation.isPending}
        onConfirm={() => {
          if (!confirmMerge) return;
          mergeIdentitiesMutation.mutate({
            primaryId: confirmMerge.primaryId,
            secondaryId: confirmMerge.secondaryId,
          });
          setConfirmMerge(null);
        }}
      />
    </div>
  );
}
